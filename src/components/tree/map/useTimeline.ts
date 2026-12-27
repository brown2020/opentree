import { useCallback, useEffect, useRef, useState } from 'react';

/** A year that can be dragged or played from the first to the last. Starts at the end, with everything shown. */
export function useTimeline(first: number, last: number) {
  const [chosen, setChosen] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const from = useRef(first);

  useEffect(() => {
    if (!playing) return;
    const started = performance.now();
    const start = from.current;
    // Slow enough to read who moved where, but never tedious.
    const duration = Math.min(45_000, Math.max(12_000, (last - first) * 90)) * ((last - start) / Math.max(1, last - first));
    let frame = requestAnimationFrame(function step(now) {
      const share = duration > 0 ? Math.min(1, (now - started) / duration) : 1;
      setChosen(Math.round(start + (last - start) * share));
      if (share < 1) frame = requestAnimationFrame(step);
      else { setPlaying(false); setChosen(null); }
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, first, last]);

  const year = chosen === null ? last : Math.min(last, Math.max(first, chosen));
  const play = useCallback(() => {
    from.current = year >= last ? first : year;
    setChosen(from.current);
    setPlaying(true);
  }, [year, first, last]);
  const pause = useCallback(() => setPlaying(false), []);
  const seek = useCallback((next: number) => { setPlaying(false); setChosen(next); }, []);
  return { year, playing, play, pause, seek };
}
