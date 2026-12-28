'use client';

import { useEffect, useState } from 'react';
import { authFetch, readApi } from '@/lib/api/authFetch';
import { MAX_CREDITS } from '@/lib/intake/costs';
import { copyForReading } from '@/lib/intake/prepare';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import { useOfferStore } from '@/lib/stores/offerStore';
import type { Photo } from '@/lib/types';
import { CreditsHint } from '@/components/credits/CreditsHint';
import { Button } from '@/components/ui/Button';
import { ErrorAlert } from '@/components/ui/ErrorAlert';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { Modal } from '@/components/ui/Modal';

/** Storage takes photos under 10 MB. */
const MAX_KEEP_BYTES = 9_500_000;

interface PhotoRestoreProps {
  photo: Photo;
  treeId: string;
  onKeep: (file: File, caption: string) => Promise<void>;
  onClose: () => void;
}

/** A repaired copy of a photograph, made by AI, shown against the original before anyone keeps it. */
export function PhotoRestore({ photo, treeId, onKeep, onClose }: PhotoRestoreProps) {
  const [colorize, setColorize] = useState(false);
  const [state, setState] = useState<'ask' | 'working' | 'compare' | 'keeping'>('ask');
  const [result, setResult] = useState<{ blob: Blob; url: string; charged: string | null } | null>(null);
  const [split, setSplit] = useState(50);
  const [error, setError] = useState<string | null>(null);
  // The offer cannot be reached over this window, so the window steps aside for it.
  const offering = useOfferStore((s) => s.offer !== null);
  const balance = useCreditsStore((s) => s.summary?.balance);
  const short = useCreditsStore((s) => state === 'ask' && s.summary !== null && s.summary.usable < MAX_CREDITS.restore);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  const restore = async () => {
    setState('working');
    setError(null);
    try {
      const original = await fetch(photo.url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('unavailable'))));
      const copy = await copyForReading(new File([original], 'photo', { type: original.type }));
      if (!copy) throw new Error('unreadable');
      const form = new FormData();
      form.set('request', JSON.stringify({ action: 'restore', treeId, colorize }));
      form.set('file', copy, 'photo');
      const response = await authFetch('/api/ai/family', { method: 'POST', body: form });
      void useCreditsStore.getState().refresh();
      if (!response.ok) {
        const failure = await readApi(response);
        setError(failure.ok ? 'The photo could not be restored.' : failure.message);
        setState('ask');
        return;
      }
      const blob = await response.blob();
      setResult({ blob, url: URL.createObjectURL(blob), charged: response.headers.get('X-Credits-Charged') });
      setSplit(50);
      setState('compare');
    } catch {
      setError('The photo could not be opened or sent. Check your connection and try again.');
      setState('ask');
    }
  };

  const keep = async () => {
    if (!result) return;
    setState('keeping');
    setError(null);
    try {
      const small = result.blob.size > MAX_KEEP_BYTES ? await copyForReading(new File([result.blob], 'restored', { type: result.blob.type })) : result.blob;
      if (!small) throw new Error('The restored photo is too large to keep.');
      const file = new File([small], `restored.${small.type === 'image/png' ? 'png' : 'jpg'}`, { type: small.type });
      await onKeep(file, `${photo.caption || 'Photo'} (restored with AI${colorize ? ', color added' : ''})`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The restored photo could not be kept. Please try again.');
      setState('compare');
    }
  };

  return (
    <Modal isOpen={!offering} onClose={state === 'keeping' ? () => undefined : onClose} title="Restore this photo" size="lg">
      <div className="space-y-5">
        <ErrorAlert message={error} onDismiss={() => setError(null)} />
        {(state === 'ask' || state === 'working') && (
          <>
            <p className="text-gray-700 dark:text-gray-300">AI makes a repaired copy: scratches, stains, creases, and fading. Your original stays exactly as it is.</p>
            <label className="flex min-h-11 items-center gap-3 text-gray-900 dark:text-gray-100">
              <input type="checkbox" checked={colorize} disabled={state === 'working'} onChange={(e) => setColorize(e.target.checked)} className="h-5 w-5 accent-emerald-700" />
              Add color to a black-and-white photo
            </label>
            <p className="text-sm text-gray-600 dark:text-gray-400">The photo is sent to an AI model. This takes about 10 credits and never more than {MAX_CREDITS.restore}{balance === undefined || short ? '' : `. You have ${balance.toLocaleString()}`}.</p>
            {state === 'ask' && <CreditsHint need={MAX_CREDITS.restore} />}
            <div className="flex flex-wrap items-center gap-3">
              {!short && <Button onClick={() => void restore()} disabled={state === 'working'}>{state === 'working' ? 'Restoring…' : 'Restore'}</Button>}
              {state === 'working' ? <span className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400"><LoadingSpinner size="sm" /> This can take a minute.</span> : <Button variant="secondary" onClick={onClose}>Not now</Button>}
            </div>
          </>
        )}
        {(state === 'compare' || state === 'keeping') && result && (
          <>
            <div className="relative overflow-hidden rounded-xl bg-gray-100 dark:bg-gray-900">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={result.url} alt="Restored copy" className="block max-h-[55vh] w-full object-contain" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.url} alt="Original" className="absolute inset-0 h-full w-full bg-gray-100 object-contain dark:bg-gray-900" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
              <div aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow" style={{ left: `${split}%` }} />
              <span className="absolute bottom-2 left-2 rounded-full bg-black/70 px-3 py-1 text-xs font-medium text-white">Original</span>
              <span className="absolute bottom-2 right-2 rounded-full bg-black/70 px-3 py-1 text-xs font-medium text-white">Restored with AI</span>
            </div>
            <input type="range" min={0} max={100} value={split} onChange={(e) => setSplit(Number(e.target.value))} aria-label="Compare the original with the restored copy" className="h-11 w-full accent-emerald-700" />
            <p className="text-sm text-gray-600 dark:text-gray-400">Look closely at the faces: AI can change small details. {result.charged && `This used ${result.charged} credits.`}</p>
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => void keep()} disabled={state === 'keeping'}>{state === 'keeping' ? 'Keeping…' : 'Keep both photos'}</Button>
              <Button variant="secondary" onClick={onClose} disabled={state === 'keeping'}>Throw away</Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
