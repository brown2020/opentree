'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { LifeEvent } from '@/lib/person/lifeEvents';
import { ancestryRecordUrl } from '@/lib/person/lifeEvents';
import { GRADE_HELP, GRADE_LABELS, gradeFact, summarizeEvidence, type EvidenceGrade } from '@/lib/person/evidence';

interface PersonFactsTimelineProps {
  events: LifeEvent[];
  treeId: string;
  loading?: boolean;
}

const GRADE_STYLE: Record<EvidenceGrade, string> = {
  strong: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
  moderate: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300',
  weak: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  unsourced: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
};
const GRADE_DOT: Record<EvidenceGrade, string> = {
  strong: 'bg-emerald-500',
  moderate: 'bg-sky-500',
  weak: 'bg-amber-500',
  unsourced: 'bg-gray-300 dark:bg-gray-500',
};
const GRADE_SHORT: Record<EvidenceGrade, string> = { strong: 'Strong', moderate: 'Moderate', weak: 'Weak', unsourced: 'Unsourced' };

/** Facts the person's own records can prove; derived family events (a child's birth) are not graded. */
const gradable = (e: LifeEvent) => e.kind === 'fact' || e.tag === 'MARR' || e.tag === 'DIV';

const DOT: Record<LifeEvent['kind'], string> = {
  fact: 'bg-emerald-500',
  family: 'bg-sky-400',
  manual: 'bg-violet-400',
};

/** Ancestry-style "Facts" timeline: date and age on the left, event, place, and sources on the right. */
export function PersonFactsTimeline({ events, treeId, loading }: PersonFactsTimelineProps) {
  const [open, setOpen] = useState<string | null>(null);
  const grades = useMemo(
    () => new Map(events.filter(gradable).map((e) => [e.key, gradeFact(e.citations).grade])),
    [events]
  );
  const summary = summarizeEvidence([...grades.values()]);

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800" aria-labelledby="facts-heading">
      <div className="mb-4 flex items-center justify-between">
        <h2 id="facts-heading" className="text-lg font-semibold text-gray-900 dark:text-gray-100">
          Facts &amp; events
        </h2>
        <div className="flex gap-3 text-xs text-gray-500 dark:text-gray-400">
          <span className="flex items-center gap-1"><span className={`h-2 w-2 rounded-full ${DOT.fact}`} />Their facts</span>
          <span className="flex items-center gap-1"><span className={`h-2 w-2 rounded-full ${DOT.family}`} />Family</span>
        </div>
      </div>
      {grades.size > 0 && (
        <div className="mb-5 rounded-lg bg-gray-50 p-3 dark:bg-gray-900/40">
          <div className="flex h-2 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700" aria-hidden="true">
            {(Object.keys(summary) as EvidenceGrade[]).map((g) => (
              <span key={g} className={GRADE_DOT[g]} style={{ width: `${(summary[g] / grades.size) * 100}%` }} />
            ))}
          </div>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600 dark:text-gray-300">
            <span className="font-medium text-gray-700 dark:text-gray-200">Evidence for {grades.size} facts:</span>
            {(Object.keys(summary) as EvidenceGrade[]).filter((g) => summary[g] > 0).map((g) => (
              <span key={g} className="flex items-center gap-1" title={GRADE_HELP[g]}>
                <span className={`h-2 w-2 rounded-full ${GRADE_DOT[g]}`} />
                {summary[g]} {GRADE_SHORT[g].toLowerCase()}
              </span>
            ))}
          </p>
        </div>
      )}
      {loading && events.length === 0 ? (
        <p className="text-sm text-gray-400">Loading…</p>
      ) : events.length === 0 ? (
        <p className="text-sm italic text-gray-400 dark:text-gray-500">No facts recorded yet.</p>
      ) : (
        <ol className="relative">
          {events.map((e, i) => (
            <li key={e.key} className="relative flex gap-4 pb-5 last:pb-0">
              {i < events.length - 1 && (
                <span className="absolute left-[7.35rem] top-3 h-full w-px bg-gray-200 dark:bg-gray-700" aria-hidden="true" />
              )}
              <div className="w-24 shrink-0 text-right">
                <div className="text-sm font-medium text-gray-900 dark:text-gray-100">{e.date || '—'}</div>
                {e.age && <div className="text-xs text-gray-500 dark:text-gray-400">{e.age}</div>}
              </div>
              <span className={`relative z-10 mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ring-4 ring-white dark:ring-gray-800 ${DOT[e.kind]}`} />
              <div className="min-w-0 flex-1">
                <div className={`text-sm font-semibold ${e.kind === 'family' ? 'text-gray-600 dark:text-gray-300' : 'text-gray-900 dark:text-gray-100'}`}>
                  {e.relatedPersonId ? (
                    <Link href={`/person/${e.relatedPersonId}?tree=${treeId}`} className="hover:text-emerald-600 dark:hover:text-emerald-400">
                      {e.label}
                    </Link>
                  ) : (
                    e.label
                  )}
                </div>
                {e.place && <div className="text-sm text-gray-600 dark:text-gray-300">{e.place}</div>}
                {e.description && <div className="text-sm text-gray-500 dark:text-gray-400">{e.description}</div>}
                {e.notes.map((n, j) => (
                  <p key={j} className="mt-1 whitespace-pre-wrap text-xs italic text-gray-500 dark:text-gray-400">{n}</p>
                ))}
                {grades.has(e.key) && (
                  <span
                    className={`mr-1.5 mt-1 inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${GRADE_STYLE[grades.get(e.key)!]}`}
                    title={`${GRADE_LABELS[grades.get(e.key)!]}: ${GRADE_HELP[grades.get(e.key)!]}`}
                  >
                    {GRADE_SHORT[grades.get(e.key)!]}
                  </span>
                )}
                {e.citations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setOpen(open === e.key ? null : e.key)}
                    aria-expanded={open === e.key}
                    className="mt-1 inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:bg-amber-900/30 dark:text-amber-300"
                  >
                    {e.citations.length} source{e.citations.length === 1 ? '' : 's'}
                  </button>
                )}
                {open === e.key && (
                  <ul className="mt-2 space-y-1 border-l-2 border-amber-200 pl-3 text-xs text-gray-600 dark:border-amber-800 dark:text-gray-300">
                    {e.citations.map((c, j) => {
                      const url = ancestryRecordUrl(c.apid);
                      return (
                        <li key={j}>
                          <span className="font-medium">{c.sourceTitle ?? 'Source'}</span>
                          {c.page && <span className="text-gray-500 dark:text-gray-400"> — {c.page}</span>}
                          {c.text && <div className="italic text-gray-500 dark:text-gray-400">“{c.text}”</div>}
                          {url && (
                            <a href={url} target="_blank" rel="noopener noreferrer" className="ml-1 text-emerald-600 hover:underline dark:text-emerald-400">
                              View record on Ancestry
                            </a>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
