import type { Recorder } from '@/lib/intake/useRecorder';

export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Start and stop speaking. Large, because the people with the most to tell are often the oldest. */
export function RecordButton({ recorder, label, large = false }: { recorder: Recorder; label: string; large?: boolean }) {
  const { recording, seconds } = recorder;
  return (
    <button
      type="button"
      onClick={() => (recording ? recorder.stop() : void recorder.start())}
      aria-pressed={recording}
      className={`inline-flex items-center justify-center gap-2.5 rounded-full font-semibold transition-colors ${large ? 'min-h-16 px-8 text-lg' : 'min-h-12 px-5 text-[15px]'} ${recording ? 'bg-red-700 text-white hover:bg-red-800' : 'bg-gray-100 text-gray-900 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-100 dark:hover:bg-gray-600'}`}
    >
      {recording ? <span className="size-3 rounded-sm bg-white" aria-hidden /> : <MicIcon className={large ? 'size-6' : 'size-5'} />}
      {recording ? <>Stop <span className="tabular-nums" aria-hidden>{clock(seconds)}</span></> : label}
    </button>
  );
}

const MicIcon = ({ className }: { className: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3" />
  </svg>
);

/** What is happening with a recording after it stops, and what to do if part of it failed. */
export function RecorderStatus({ recorder }: { recorder: Recorder }) {
  return (
    <div aria-live="polite" className="text-[15px]">
      {recorder.pending > 0 && <p className="text-gray-600 dark:text-gray-300">Writing down what you said…</p>}
      {recorder.audio && !recorder.recording && (
        <p className="text-gray-600 dark:text-gray-300">
          OpenTree keeps the words, not the sound.{' '}
          <a href={recorder.audio.url} download={`family-recording.${recorder.audio.extension}`} className="font-semibold text-emerald-700 underline dark:text-emerald-400">Save the recording to this device</a>
        </p>
      )}
      {recorder.error && (
        <p role="alert" className="mt-1 text-red-800 dark:text-red-300">
          {recorder.error}{' '}
          {recorder.failed > 0 && <button type="button" onClick={recorder.retry} className="font-semibold underline">Try again</button>}
        </p>
      )}
    </div>
  );
}
