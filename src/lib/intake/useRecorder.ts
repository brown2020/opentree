'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { authFetch, readApi } from '@/lib/api/authFetch';
import { RECORDING_PART_SECONDS } from './costs';
import { useCreditsStore } from '@/lib/stores/creditsStore';

/**
 * Records in short stretches that are written down as they finish, so a long
 * conversation never depends on one large upload. A second, unbroken
 * recording is kept on the device for the family to download.
 */
export interface Recorder {
  supported: boolean;
  recording: boolean;
  seconds: number;
  /** Stretches still being written down. */
  pending: number;
  error: string | null;
  audio: { url: string; extension: string } | null;
  start(): Promise<void>;
  stop(): void;
  /** Send again the stretches that failed. */
  retry(): void;
  failed: number;
}

const TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];

interface Part { index: number; blob: Blob; seconds: number }

export function useRecorder(treeId: string, onText: (text: string) => void): Recorder {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [audio, setAudio] = useState<Recorder['audio']>(null);
  const [failedParts, setFailedParts] = useState<Part[]>([]);
  const session = useRef<{ stream: MediaStream; whole: MediaRecorder; part: MediaRecorder; stopped: boolean; ticker: ReturnType<typeof setInterval>; cut: ReturnType<typeof setInterval> } | null>(null);
  // Texts come back in any order, but are handed on in the order they were spoken.
  const order = useRef({ next: 0, count: 0, done: new Map<number, string>() });
  const deliver = useRef(onText);
  useEffect(() => { deliver.current = onText; }, [onText]);

  const finish = useCallback((index: number, text: string) => {
    const o = order.current;
    o.done.set(index, text);
    while (o.done.has(o.next)) {
      const ready = o.done.get(o.next)!;
      o.done.delete(o.next++);
      if (ready) deliver.current(ready);
    }
  }, []);

  const send = useCallback(async (part: Part) => {
    setPending((n) => n + 1);
    try {
      const form = new FormData();
      form.set('request', JSON.stringify({ action: 'transcribe', treeId, seconds: part.seconds }));
      form.set('file', part.blob, 'recording');
      const result = await readApi<{ text: string; balance: number }>(await authFetch('/api/ai/family', { method: 'POST', body: form }));
      if (!result.ok) throw new Error(result.message);
      void useCreditsStore.getState().refresh();
      finish(part.index, result.data.text);
    } catch (e) {
      setFailedParts((list) => [...list, part]);
      setError(e instanceof Error && e.message && !/fetch|network/i.test(e.message) ? e.message : 'Part of the recording could not be written down.');
    } finally {
      setPending((n) => n - 1);
    }
  }, [treeId, finish]);

  const stop = useCallback(() => {
    const s = session.current;
    if (!s || s.stopped) return;
    s.stopped = true;
    clearInterval(s.ticker);
    clearInterval(s.cut);
    if (s.part.state !== 'inactive') s.part.stop();
    if (s.whole.state !== 'inactive') s.whole.stop();
    setRecording(false);
  }, []);
  useEffect(() => stop, [stop]);

  const start = useCallback(async () => {
    setError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } });
    } catch {
      setError('OpenTree may not use the microphone. Allow it in your browser’s settings, then try again.');
      return;
    }
    const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const options = { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32_000 };
    const startPart = () => {
      const recorder = new MediaRecorder(stream, options);
      const began = Date.now();
      const index = order.current.count++;
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = () => {
        const length = (Date.now() - began) / 1000;
        if (length < 0.7 || chunks.length === 0) finish(index, '');
        else void send({ index, blob: new Blob(chunks, { type: recorder.mimeType }), seconds: Math.round(length) });
      };
      recorder.start();
      return recorder;
    };
    const whole = new MediaRecorder(stream, { ...options, audioBitsPerSecond: 64_000 });
    const all: Blob[] = [];
    whole.ondataavailable = (e) => { if (e.data.size) all.push(e.data); };
    whole.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      setAudio((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return { url: URL.createObjectURL(new Blob(all, { type: whole.mimeType })), extension: whole.mimeType.includes('mp4') ? 'm4a' : whole.mimeType.includes('ogg') ? 'ogg' : 'webm' };
      });
    };
    whole.start(1000);
    const began = Date.now();
    setSeconds(0);
    setRecording(true);
    const s = {
      stream, whole, part: startPart(), stopped: false,
      ticker: setInterval(() => setSeconds(Math.floor((Date.now() - began) / 1000)), 500),
      cut: setInterval(() => {
        const last = s.part;
        s.part = startPart();
        last.stop();
      }, RECORDING_PART_SECONDS * 1000),
    };
    session.current = s;
    // Unplugging the microphone or a phone call ends the track without asking.
    stream.getAudioTracks()[0]?.addEventListener('ended', stop);
  }, [finish, send, stop]);

  const retry = useCallback(() => {
    setError(null);
    const again = failedParts;
    setFailedParts([]);
    again.forEach((p) => void send(p));
  }, [failedParts, send]);

  return {
    supported: typeof window !== 'undefined' && 'MediaRecorder' in window && Boolean(navigator.mediaDevices),
    recording, seconds, pending, error, audio, start, stop, retry, failed: failedParts.length,
  };
}
