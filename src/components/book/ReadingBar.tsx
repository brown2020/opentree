import type { ReadAloud } from '@/lib/book/useReadAloud';

/** Stays at the bottom while something is being read, with buttons big enough for any thumb. */
export function ReadingBar({ voice }: { voice: ReadAloud }) {
  if (voice.state === 'idle') return null;
  const button = 'min-h-14 rounded-lg px-7 text-lg font-semibold';
  return (
    <div role="region" aria-label="Reading aloud" className="fixed inset-x-0 bottom-0 z-30 flex justify-center gap-3 border-t border-gray-200 bg-gray-50/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur dark:border-gray-700 dark:bg-gray-900/95 print:hidden">
      {voice.state === 'reading'
        ? <button type="button" onClick={voice.pause} className={`${button} bg-emerald-700 text-white hover:bg-emerald-800`}>Pause</button>
        : <button type="button" onClick={voice.resume} className={`${button} bg-emerald-700 text-white hover:bg-emerald-800`}>Go on</button>}
      <button type="button" onClick={voice.stop} className={`${button} bg-gray-200 text-gray-900 hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-100 dark:hover:bg-gray-600`}>Stop</button>
    </div>
  );
}
