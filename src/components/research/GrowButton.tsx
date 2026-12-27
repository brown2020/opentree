'use client';

import { useResearchStore } from '@/lib/research/session';
import { isActive } from '@/lib/researcher/journal';
import { useResearcherStore } from '@/lib/researcher/session';
import { LiveDot } from './ResearchProvider';

/** The one button that starts it all; doubles as the live status while research runs. */
export function GrowButton({ treeId, className = '' }: { treeId: string; className?: string }) {
  const view = useResearchStore((s) => s.views[treeId]);
  const open = useResearchStore((s) => s.panelOpen);
  const setOpen = useResearchStore((s) => s.setPanelOpen);
  const run = view?.state?.latest;
  const ai = useResearcherStore((s) => s.views[treeId]?.data);
  const aiRunning = isActive(ai?.view);
  const running = aiRunning || view?.phase === 'running' || view?.phase === 'starting';
  const found = aiRunning ? ai?.run?.adds.length ?? 0 : run?.adds.length ?? 0;
  const reviews = (run && !run.undone ? run.reviews.length : 0) + (ai?.leads.length ?? 0);
  return (
    <button
      type="button"
      onClick={() => setOpen(!open)}
      aria-expanded={open}
      aria-controls="research-panel"
      className={`inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-emerald-700 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${className}`}
    >
      {running ? <LiveDot /> : <SproutIcon />}
      {running ? <span className="tabular-nums">{found} found</span> : <span>Grow<span className="max-sm:sr-only"> my tree</span></span>}
      {!running && reviews > 0 && <span className="rounded-full bg-amber-300 px-1.5 text-xs font-bold text-amber-950" aria-label={`${reviews} to review`}>{reviews}</span>}
    </button>
  );
}

export function SproutIcon({ className = 'size-4.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 21v-9M12 12c0-4 2.5-7 8-7 0 5-3 7.5-8 7.5M12 15c0-3-2-5.500-7-5.500 0 4 2.500 5.500 7 5.500" />
    </svg>
  );
}
