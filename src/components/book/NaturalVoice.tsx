'use client';

import { useEffect, useState } from 'react';
import { authFetch, readApi } from '@/lib/api/authFetch';
import { MAX_CREDITS } from '@/lib/intake/costs';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import { CreditsHint } from '@/components/credits/CreditsHint';
import { quiet } from './FamilyPage';

const MAX_CHARACTERS = 4000;

/** A studio-like voice for one chapter. It costs credits, so it is asked for and never starts by itself. */
export function NaturalVoice({ treeId, personId, name, text, onPlay }: { treeId: string; personId: string; name: string; text: string; onPlay: () => void }) {
  const [state, setState] = useState<'idle' | 'asking' | 'working'>('idle');
  const [audio, setAudio] = useState<{ url: string; extension: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const short = useCreditsStore((s) => state === 'asking' && s.summary !== null && s.summary.usable < MAX_CREDITS.narrate);
  useEffect(() => () => { if (audio) URL.revokeObjectURL(audio.url); }, [audio]);
  // Never cut in the middle of a sentence.
  const said = text.length <= MAX_CHARACTERS ? text : text.slice(0, text.lastIndexOf('. ', MAX_CHARACTERS) + 1) || text.slice(0, MAX_CHARACTERS);

  const make = async () => {
    setState('working');
    setError(null);
    try {
      const form = new FormData();
      form.set('request', JSON.stringify({ action: 'narrate', treeId, personId, text: said }));
      const response = await authFetch('/api/ai/family', { method: 'POST', body: form });
      void useCreditsStore.getState().refresh();
      if (!response.ok) {
        const failure = await readApi(response);
        setError(failure.ok ? 'The recording could not be made.' : failure.message);
      } else {
        const blob = await response.blob();
        setAudio({ url: URL.createObjectURL(blob), extension: blob.type.includes('wav') ? 'wav' : 'mp3' });
      }
    } catch {
      setError('The recording could not be made. Check your connection and try again.');
    }
    setState('idle');
  };

  return (
    <div className="mt-4 text-[15px] text-gray-700 dark:text-gray-300 print:hidden" aria-live="polite">
      {audio ? (
        <div className="space-y-1">
          <audio controls src={audio.url} onPlay={onPlay} aria-label={`${name}, read by an AI voice`} className="w-full max-w-md" />
          <p>An AI voice.{said.length < text.length && ' It reads the first part of this long chapter.'} <a href={audio.url} download={`${name}.${audio.extension}`} className="font-medium text-emerald-700 underline dark:text-emerald-400">Save it to this device</a></p>
        </div>
      ) : state === 'idle' ? (
        <button type="button" onClick={() => setState('asking')} className={quiet}>Make a recording with a natural voice</button>
      ) : (
        <>
        {state === 'asking' && <CreditsHint need={MAX_CREDITS.narrate} className="mb-2" />}
        <p>
          This chapter is sent to an AI voice. It takes about {Math.max(1, Math.ceil(said.length * 0.003))} credits, never more than {MAX_CREDITS.narrate}.{' '}
          {!short && <button type="button" disabled={state === 'working'} onClick={() => void make()} className={`${quiet} mr-4`}>{state === 'working' ? 'Recording…' : 'Make it'}</button>}
          {state === 'asking' && <button type="button" onClick={() => setState('idle')} className="min-h-11 hover:underline">Not now</button>}
        </p>
        </>
      )}
      {error && <p role="alert" className="text-red-800 dark:text-red-300">{error}</p>}
    </div>
  );
}
