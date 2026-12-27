'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Spoken } from './book';

export interface ReadAloud {
  supported: boolean;
  state: 'idle' | 'reading' | 'paused';
  /** The sentence being read, so the page can mark it. */
  current: string | null;
  read(parts: Spoken[]): void;
  pause(): void;
  resume(): void;
  stop(): void;
}

/** The nicest voice the device has for the page's language. */
function bestVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en'));
  const near = voices.filter((v) => v.lang === navigator.language);
  const nice = (v: SpeechSynthesisVoice) => Number(/natural|premium|enhanced|neural/i.test(v.name)) * 2 + Number(v.default);
  return [...(near.length > 0 ? near : voices)].sort((a, b) => nice(b) - nice(a))[0] ?? null;
}

/**
 * Reads text aloud with the device's own voice: free, private, and for
 * everyone who can see the page. One sentence at a time, because browsers
 * cut long speech short and so the reader can follow along.
 */
export function useReadAloud(): ReadAloud {
  const [state, setState] = useState<ReadAloud['state']>('idle');
  const [current, setCurrent] = useState<string | null>(null);
  const queue = useRef<Spoken[]>([]);
  /** Goes up whenever reading starts or stops, so that late events from the device are ignored. */
  const turn = useRef(0);
  const [supported] = useState(() => typeof window !== 'undefined' && 'speechSynthesis' in window);

  const stop = useCallback(() => {
    turn.current += 1;
    queue.current = [];
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    setState('idle');
    setCurrent(null);
  }, []);

  const go = useCallback(() => {
    const mine = ++turn.current;
    window.speechSynthesis.cancel();
    const next = () => {
      if (mine !== turn.current) return;
      const part = queue.current[0];
      if (!part) { setState('idle'); setCurrent(null); return; }
      const speech = new SpeechSynthesisUtterance(part.text);
      const voice = bestVoice();
      if (voice) speech.voice = voice;
      speech.lang = voice?.lang ?? 'en-US';
      speech.rate = 0.92;
      const done = () => { if (mine === turn.current) { queue.current = queue.current.slice(1); next(); } };
      speech.onend = done;
      speech.onerror = (e) => { if (e.error === 'not-allowed') { if (mine === turn.current) stop(); } else done(); };
      setCurrent(part.id);
      document.getElementById(part.id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      window.speechSynthesis.speak(speech);
    };
    setState('reading');
    next();
  }, [stop]);

  const read = useCallback((parts: Spoken[]) => { queue.current = parts; go(); }, [go]);
  // Pausing in the middle of a sentence is unreliable on phones, so the sentence is started again instead.
  const pause = useCallback(() => { turn.current += 1; window.speechSynthesis.cancel(); setState('paused'); }, []);
  useEffect(() => stop, [stop]);
  return { supported, state, current, read, pause, resume: go, stop };
}

export const reading = 'rounded bg-amber-100 dark:bg-amber-900/50 print:bg-transparent';
