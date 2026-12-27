'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { loadGazetteer, locatePlace, type Gazetteer } from '@/lib/geo/places';
import { ancestryRecordUrl, type LifeEvent } from '@/lib/person/lifeEvents';
import { GRADE_HELP, GRADE_LABELS, gradeFact, summarizeEvidence, type EvidenceGrade } from '@/lib/person/evidence';
import { worldMoments, type WorldMoment } from '@/lib/person/history';
import { LifeMap, type LifeStop } from './LifeMap';

interface PersonFactsTimelineProps {
  events: LifeEvent[];
  treeId: string;
  name: string;
  isLiving: boolean;
  loading?: boolean;
}

const GRADE_DOT: Record<EvidenceGrade, string> = {
  strong: 'bg-emerald-600',
  moderate: 'bg-sky-600',
  weak: 'bg-amber-500',
  unsourced: 'bg-gray-300 dark:bg-gray-500',
};

/** Facts the person's own records can prove; derived family events (a child's birth) are not graded. */
const gradable = (e: LifeEvent) => e.kind === 'fact' || e.tag === 'MARR' || e.tag === 'DIV';
/** Where a parent or spouse died says little about where this person was. */
const placesThem = (e: LifeEvent) => e.kind !== 'family' || e.tag === 'MARR' || e.tag === 'CHILD_BIRTH';

const DOT: Record<LifeEvent['kind'], string> = {
  fact: 'bg-emerald-700 dark:bg-emerald-400',
  family: 'bg-sky-600 dark:bg-sky-400',
  manual: 'bg-violet-600 dark:bg-violet-400',
};

type Row = { kind: 'event'; event: LifeEvent } | { kind: 'world'; moment: WorldMoment };

/** World events sit between the person's own dated events, by year. */
function weave(events: LifeEvent[], moments: WorldMoment[]): Row[] {
  const rows: Row[] = [];
  const waiting = [...moments];
  for (const event of events) {
    const year = event.sortKey === null ? null : Number(/\d{3,4}/.exec(event.rawDate ?? '')?.[0] ?? NaN) || null;
    while (event.key !== 'birth' && waiting.length > 0 && (year === null || waiting[0].from < year)) rows.push({ kind: 'world', moment: waiting.shift()! });
    rows.push({ kind: 'event', event });
  }
  return [...rows, ...waiting.map((moment) => ({ kind: 'world' as const, moment }))];
}

/** The person's life in order, with the map moving along as you read and a few world events for context. */
export function PersonFactsTimeline({ events, treeId, name, isLiving, loading }: PersonFactsTimelineProps) {
  const [open, setOpen] = useState<string | null>(null);
  const [gazetteer, setGazetteer] = useState<Gazetteer | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const hasPlaces = events.some((e) => e.place && placesThem(e));

  useEffect(() => {
    if (!hasPlaces) return;
    let live = true;
    loadGazetteer().then((g) => live && setGazetteer(g), () => undefined);
    return () => { live = false; };
  }, [hasPlaces]);

  const rows = useMemo(() => weave(events, worldMoments(events, isLiving)), [events, isLiving]);
  const { stops, stopOf } = useMemo(() => {
    const stops: LifeStop[] = [];
    const stopOf = new Map<string, number>();
    for (const e of gazetteer ? events : []) {
      const at = e.place && placesThem(e) ? locatePlace(gazetteer!, e.place) : null;
      // A bare country is not a place to stand on the map.
      if (!at || at.precision === 'country') continue;
      const last = stops[stops.length - 1];
      if (!last || last.at.point.join() !== at.point.join()) stops.push({ key: e.key, place: e.place!, at });
      stopOf.set(e.key, stops.length - 1);
    }
    return { stops, stopOf };
  }, [events, gazetteer]);

  useEffect(() => {
    if (!list.current || stops.length === 0) return;
    const seen = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) setReading((entry.target as HTMLElement).dataset.key!);
    }, { rootMargin: '-42% 0px -48% 0px' });
    for (const item of list.current.querySelectorAll('[data-key]')) seen.observe(item);
    return () => seen.disconnect();
  }, [stops, rows]);

  const current = useMemo(() => {
    if (reading === null) return null;
    let at: number | null = null;
    for (const e of events) {
      at = stopOf.get(e.key) ?? at;
      if (e.key === reading) return at;
    }
    return at;
  }, [reading, events, stopOf]);

  const grades = useMemo(() => new Map(events.filter(gradable).map((e) => [e.key, gradeFact(e.citations).grade])), [events]);
  const summary = summarizeEvidence([...grades.values()]);
  const mapped = stops.length > 0;

  return (
    <section aria-labelledby="facts-heading">
      <h2 id="facts-heading" className="text-3xl tracking-tight text-gray-900 dark:text-gray-100">Facts &amp; events</h2>
      {grades.size > 0 && (
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-600 dark:text-gray-300">
          <span>Evidence for {grades.size} {grades.size === 1 ? 'fact' : 'facts'}:</span>
          {(Object.keys(summary) as EvidenceGrade[]).filter((g) => summary[g] > 0).map((g) => (
            <span key={g} className="flex items-center gap-1.5" title={GRADE_HELP[g]}>
              <span className={`size-2 rounded-full ${GRADE_DOT[g]}`} />
              {summary[g]} {g}
            </span>
          ))}
        </p>
      )}
      {loading && events.length === 0 ? (
        <p className="mt-6 text-sm text-gray-600 dark:text-gray-300">Loading…</p>
      ) : events.length === 0 ? (
        <p className="mt-6 text-sm text-gray-600 dark:text-gray-300">No facts recorded yet.</p>
      ) : (
        <div className={mapped ? 'mt-6 gap-10 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]' : 'mt-6 max-w-2xl'}>
          {mapped && (
            <div className="sticky -top-4 z-20 -mx-4 mb-6 h-56 overflow-hidden [&>div]:rounded-none lg:[&>div]:rounded-3xl lg:top-0 lg:order-last lg:mx-0 lg:mb-0 lg:h-[min(70dvh,620px)]">
              <LifeMap stops={stops} current={current} label={`Map of the places in ${name}’s life: ${stops.map((s) => s.place).join('; ')}`} />
            </div>
          )}
          <ol ref={list} className={mapped ? 'lg:pt-[12dvh] lg:pb-[24dvh]' : ''}>
            {rows.map((row, i) => {
              const last = i === rows.length - 1;
              if (row.kind === 'world') {
                const { from, to, text, key } = row.moment;
                return (
                  <li key={key} className="relative flex gap-4 pb-8">
                    {!last && <Thread />}
                    <span className="w-20 shrink-0 text-right text-sm text-gray-500 tabular-nums dark:text-gray-400">{from}{to > from && <>–<wbr />{to}</>}</span>
                    <span className="relative z-10 mt-1.5 size-2.5 shrink-0 rounded-full border-2 border-gray-400 bg-gray-50 dark:border-gray-500 dark:bg-gray-900" />
                    <p className="min-w-0 flex-1 font-serif text-[15px] leading-snug text-gray-600 italic dark:text-gray-300"><span className="sr-only">In the world: </span>{text}</p>
                  </li>
                );
              }
              const e = row.event;
              const grade = grades.get(e.key);
              return (
                <li key={e.key} data-key={e.key} className={`relative flex gap-4 transition-opacity ${last ? '' : 'pb-8'}`}>
                  {!last && <Thread />}
                  <div className="w-20 shrink-0 text-right">
                    <div className="text-sm font-medium text-gray-900 tabular-nums dark:text-gray-100">{e.date || <span className="text-gray-500">No date</span>}</div>
                    {e.age && <div className="text-xs text-gray-500 dark:text-gray-400">{e.age}</div>}
                  </div>
                  <span className={`relative z-10 mt-1.5 size-2.5 shrink-0 rounded-full ring-4 ring-gray-50 dark:ring-gray-900 ${DOT[e.kind]}`} />
                  <div className="min-w-0 flex-1">
                    <div className="font-serif text-xl leading-tight text-gray-900 dark:text-gray-100">
                      {e.relatedPersonId ? <Link href={`/person/${e.relatedPersonId}?tree=${treeId}`} className="hover:underline">{e.label}</Link> : e.label}
                    </div>
                    {e.place && <div className="mt-0.5 text-sm text-gray-700 dark:text-gray-200">{e.place}</div>}
                    {e.description && <div className="mt-0.5 text-sm text-gray-600 dark:text-gray-300">{e.description}</div>}
                    {e.notes.map((n, j) => (
                      <p key={j} className="mt-1 text-xs whitespace-pre-wrap text-gray-600 dark:text-gray-400">{n}</p>
                    ))}
                    {grade && (
                      <div className="mt-1.5 flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-400">
                        <span className={`size-2 rounded-full ${GRADE_DOT[grade]}`} />
                        <span title={GRADE_HELP[grade]}>{GRADE_LABELS[grade]}</span>
                        {e.citations.length > 0 && (
                          <button type="button" onClick={() => setOpen(open === e.key ? null : e.key)} aria-expanded={open === e.key} className="font-medium text-emerald-800 hover:underline dark:text-emerald-300">
                            {e.citations.length === 1 ? 'See the source' : `See ${e.citations.length} sources`}
                          </button>
                        )}
                      </div>
                    )}
                    {open === e.key && (
                      <ul className="mt-2 space-y-2 rounded-2xl bg-white p-4 text-xs leading-relaxed text-gray-700 dark:bg-gray-800 dark:text-gray-200">
                        {e.citations.map((c, j) => {
                          const url = ancestryRecordUrl(c.apid) ?? (/^https?:\/\//i.test(c.url ?? '') ? c.url! : null);
                          return (
                            <li key={j}>
                              <span className="font-medium">{c.sourceTitle ?? 'Source'}</span>
                              {c.page && <span>, {c.page}</span>}
                              {c.text && <div className="text-gray-600 dark:text-gray-300">“{c.text}”</div>}
                              {url && (
                                <a href={url} target="_blank" rel="noopener noreferrer" className="font-medium text-emerald-800 hover:underline dark:text-emerald-300">
                                  {c.apid ? 'View record on Ancestry' : 'Open the source'}
                                </a>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}

const Thread = () => <span className="absolute top-3 left-[6.3rem] h-full w-px bg-gray-300 dark:bg-gray-700" aria-hidden />;
