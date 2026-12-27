'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { geoMercator } from 'd3-geo';
import { select } from 'd3-selection';
import { zoom as d3Zoom, zoomIdentity, type ZoomBehavior } from 'd3-zoom';
import 'd3-transition';
import { foldPlace, loadGazetteer, locatePlace, type Gazetteer, type Point } from '@/lib/geo/places';
import type { Person } from '@/lib/types';
import { useResearchStore } from '@/lib/research/session';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import { buildFamilyMap, shortPlace, type Journey, type PlaceDot, type Side, type Step } from '@/lib/tree/familyMap';
import { MapBase, MapCredit } from './MapBase';
import { useTimeline } from './useTimeline';
import styles from './map.module.css';

const SIZE = 1000;
const projection = geoMercator().scale(SIZE / (2 * Math.PI)).translate([SIZE / 2, SIZE / 2]);
const project = ([lat, lon]: Point) => projection([lon, Math.max(-75, Math.min(78, lat))]) as [number, number];
const radius = (count: number) => 3.5 + Math.sqrt(Math.max(0, count - 1)) * 1.7;
const COLORS = ['#b07a1e', '#4c8c37', '#2f749c', '#b5523d'];
const colorOf = (side: Side) => (side === null ? 'var(--other)' : COLORS[side]);

/** An arc that bows to the left of travel, so trips in opposite directions do not overlap. */
function arc(from: Point, to: Point): string {
  const [x1, y1] = project(from);
  const [x2, y2] = project(to);
  const bend = 0.2;
  return `M${x1},${y1}Q${(x1 + x2) / 2 + (y2 - y1) * bend},${(y1 + y2) / 2 - (x2 - x1) * bend} ${x2},${y2}`;
}

type Pick = { kind: 'dot'; key: string } | { kind: 'journey'; key: string } | null;

interface FamilyMapViewProps {
  treeId: string;
  index: FamilyIndex;
  homeId: string | null;
  getLifespanLabel: (person: Person) => string;
}

/** Where every generation was born and how the family got from place to place, played through time. */
export function FamilyMapView({ treeId, index, homeId, getLifespanLabel }: FamilyMapViewProps) {
  const [gazetteer, setGazetteer] = useState<Gazetteer | null>(null);
  const [failed, setFailed] = useState(false);
  const [scope, setScope] = useState<'line' | 'everyone'>('line');
  const [picked, pick] = useState<Pick>(null);
  const research = useResearchStore((s) => s.views[treeId]);
  const geo = research?.state?.geo;
  const geoSize = geo?.size ?? 0;

  useEffect(() => {
    let live = true;
    loadGazetteer().then((g) => live && setGazetteer(g), () => live && setFailed(true));
    return () => { live = false; };
  }, []);

  const map = useMemo(() => {
    if (!gazetteer) return null;
    const exact = new Map([...(geoSize ? geo! : [])].map(([place, point]) => [foldPlace(place), point]));
    return buildFamilyMap(index, homeId, scope, (place) => {
      const found = locatePlace(gazetteer, place);
      // Sources give exact coordinates for places too small or too old for the list.
      const point = exact.get(foldPlace(place));
      return point && found?.precision !== 'country' ? { point, precision: 'town' } : found;
    });
  }, [gazetteer, geo, geoSize, index, homeId, scope]);

  if (failed) return <Empty title="The map could not be loaded" text="Check your connection, then open this view again." />;
  if (!map) return <Empty title="Unfolding the map…" />;
  if (map.dots.length === 0) {
    return <Empty title="No places to show yet" text="Add birthplaces such as “Cork, Ireland”, or use Grow my tree to find them, and your family’s moves appear here." />;
  }
  return <Atlas key={scope} map={map} index={index} treeId={treeId} scope={scope} onScope={(s) => { pick(null); setScope(s); }} picked={picked} pick={pick} getLifespanLabel={getLifespanLabel} />;
}

function Empty({ title, text }: { title: string; text?: string }) {
  return (
    <div className={`${styles.sea} grid h-full place-items-center p-8 text-center`} role="status">
      <div className="max-w-sm">
        <p className="font-serif text-2xl">{title}</p>
        {text && <p className="mt-2 text-sm leading-relaxed opacity-75">{text}</p>}
      </div>
    </div>
  );
}

interface AtlasProps extends Pick2 {
  map: ReturnType<typeof buildFamilyMap>;
  index: FamilyIndex;
  treeId: string;
  scope: 'line' | 'everyone';
  onScope: (scope: 'line' | 'everyone') => void;
  getLifespanLabel: FamilyMapViewProps['getLifespanLabel'];
}
interface Pick2 { picked: Pick; pick: (pick: Pick) => void }

function Atlas({ map, index, treeId, scope, onScope, picked, pick, getLifespanLabel }: AtlasProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const groupRef = useRef<SVGGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [scale, setScale] = useState(1);
  const first = map.firstYear ?? 0;
  const last = map.lastYear ?? 0;
  const { year, playing, play, pause, seek } = useTimeline(first, last);
  const name = (id: string) => { const p = index.byId.get(id); return p ? `${p.firstName} ${p.lastName}`.trim() : 'Someone'; };

  const zoomTo = (points: Point[], animate: boolean) => {
    const el = svgRef.current;
    if (!el || !zoomRef.current || points.length === 0) return;
    const { width, height } = el.getBoundingClientRect();
    const phone = width < 700;
    const box = { left: 40, right: phone ? 40 : 360, top: 100, bottom: phone ? 230 : 120 };
    const xy = points.map(project);
    const [x0, x1] = [Math.min(...xy.map((p) => p[0])), Math.max(...xy.map((p) => p[0]))];
    const [y0, y1] = [Math.min(...xy.map((p) => p[1])), Math.max(...xy.map((p) => p[1]))];
    const w = Math.max(80, width - box.left - box.right);
    const h = Math.max(80, height - box.top - box.bottom);
    const k = Math.min(110, w / Math.max(1, x1 - x0), h / Math.max(1, y1 - y0));
    const target = zoomIdentity.translate(box.left + w / 2 - (k * (x0 + x1)) / 2, box.top + h / 2 - (k * (y0 + y1)) / 2).scale(k);
    const svg = select(el);
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (animate && !still) svg.transition().duration(900).call(zoomRef.current.transform, target);
    else svg.call(zoomRef.current.transform, target);
  };

  useEffect(() => {
    const el = svgRef.current!;
    const zoom = d3Zoom<SVGSVGElement, unknown>().scaleExtent([0.6, 240]).on('zoom', ({ transform }) => {
      groupRef.current?.setAttribute('transform', transform.toString());
      groupRef.current?.style.setProperty('--k', String(transform.k));
      // Labels are re-laid out only when the zoom level changes noticeably.
      setScale(2 ** (Math.round(Math.log2(transform.k) * 3) / 3));
    });
    zoomRef.current = zoom;
    select(el).call(zoom).on('dblclick.zoom', null);
    zoomTo(map.dots.map((d) => d.point), false);
    return () => { select(el).on('.zoom', null); };
    // The camera is placed once; later finds must not move it under the user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reached = (y: number | null) => (y === null ? year >= last : y <= year);
  const seen = (d: PlaceDot) => [...d.births, ...d.deaths].filter((b) => reached(b.year)).length;
  const births = map.dots.reduce((n, d) => n + d.births.filter((b) => reached(b.year)).length, 0);
  const current = [...map.journeys].reverse().find((j) => j.year !== null && j.year <= year);
  const chosenJourney = picked?.kind === 'journey' ? map.journeys.find((j) => j.key === picked.key) : undefined;
  const chosenDot = picked?.kind === 'dot' ? map.dots.find((d) => d.key === picked.key) : undefined;
  const labels = useMemo(() => placeLabels(map.dots, scale), [map.dots, scale]);
  const choose = (journey: Journey) => {
    pause();
    pick({ kind: 'journey', key: journey.key });
    zoomTo([journey.from.point, journey.to.point], true);
  };

  return (
    <div className={`${styles.sea} absolute inset-0`}>
      <svg ref={svgRef} className="size-full cursor-grab touch-none select-none active:cursor-grabbing" role="group" aria-label={`Map of ${map.placed} birthplaces from ${first} to ${last}`} onClick={() => pick(null)}>
        <g ref={groupRef}>
          <MapBase projection={projection} />
          <g fill="none" strokeLinecap="round">
            {map.journeys.map((j) => {
              const on = reached(j.year);
              const active = chosenJourney ? chosenJourney === j : playing && current === j;
              return (
                <path key={j.key} d={arc(j.from.point, j.to.point)} pathLength={1} stroke={colorOf(j.side)} data-on={on} data-active={active} data-dim={!!picked && !active}
                  className={styles.arc} style={{ '--w': 1.3 + Math.log2(j.steps.length) * 0.8 } as React.CSSProperties}
                  onClick={(e) => { e.stopPropagation(); pause(); pick({ kind: 'journey', key: j.key }); }} />
              );
            })}
          </g>
          {map.dots.map((d) => {
            const count = seen(d);
            const [x, y] = project(d.point);
            const known = d.precision === 'town';
            return (
              <g key={d.key} transform={`translate(${x} ${y})`}>
                <g className={styles.dot} data-on={count > 0} role="button" tabIndex={count > 0 ? 0 : -1} aria-label={`${shortPlace(d.place)}: ${count} ${count === 1 ? 'person' : 'people'}`}
                  onClick={(e) => { e.stopPropagation(); pause(); pick({ kind: 'dot', key: d.key }); }}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick({ kind: 'dot', key: d.key }); } }}>
                  <circle r={12} fill="transparent" />
                  <circle r={radius(count)} fill={known ? colorOf(d.side) : 'var(--land)'} stroke={known ? 'var(--land)' : colorOf(d.side)} strokeWidth={known ? 1.2 : 2.2} />
                </g>
              </g>
            );
          })}
          {map.dots.filter((d) => labels.has(d.key)).map((d) => {
            const [x, y] = project(d.point);
            return (
              <g key={d.key} transform={`translate(${x} ${y})`} aria-hidden>
                <text className={`${styles.dot} ${styles.label}`} data-on={seen(d) > 0} y={-6 - radius(seen(d))}>{d.place.split(',')[0]}</text>
              </g>
            );
          })}
        </g>
      </svg>

      <aside className={styles.side} aria-label="Family journeys">
        {chosenJourney ? (
          <JourneyCard journey={chosenJourney} treeId={treeId} name={name} onClose={() => pick(null)} />
        ) : chosenDot ? (
          <DotCard dot={chosenDot} treeId={treeId} name={name} index={index} getLifespanLabel={getLifespanLabel} onClose={() => pick(null)} />
        ) : playing && current ? (
          <div aria-live="off">
            <p className="font-serif text-4xl tabular-nums">{current.year}</p>
            <p className="mt-2 text-[15px] leading-relaxed"><Told journey={current} name={name} /></p>
          </div>
        ) : (
          <>
            <h2 className="font-serif text-xl">Family journeys</h2>
            <p className="mt-1 text-xs opacity-70">
              {map.journeys.length === 0 ? 'Every generation here stayed near the one before it.' : 'Places where a life or a generation began and ended far apart.'}
            </p>
            <ol className={styles.list}>
              {map.journeys.map((j) => (
                <li key={j.key}>
                  <button type="button" onClick={() => choose(j)} className={styles.row}>
                    <span className="w-10 shrink-0 tabular-nums opacity-70">{j.year ?? '?'}</span>
                    <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: colorOf(j.side) }} />
                    <span className="min-w-0">{shortPlace(j.from.place)} <span className="opacity-60">to</span> {shortPlace(j.to.place)}</span>
                  </button>
                </li>
              ))}
            </ol>
            <MapCredit className="mt-3 opacity-70" />
          </>
        )}
      </aside>

      <div className={styles.time}>
        <button type="button" onClick={playing ? pause : () => { pick(null); zoomTo(map.dots.map((d) => d.point), true); play(); }} className={styles.play} aria-label={playing ? 'Pause' : 'Play through time'}>
          <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden><path d={playing ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 4.500v15l12-7.500z'} /></svg>
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <output className="font-serif text-xl tabular-nums">{year}</output>
            <span className="truncate text-xs opacity-70">{births} of {map.placed} born{map.unplaced.length > 0 && <span title={map.unplaced.slice(0, 12).join('\n')}> · {map.unplaced.length} {map.unplaced.length === 1 ? 'place' : 'places'} not found</span>}</span>
          </div>
          <input type="range" min={first} max={last} value={year} onChange={(e) => seek(Number(e.target.value))} aria-label="Year" className="w-full accent-emerald-700" />
        </div>
        <label className="shrink-0 text-xs">
          <span className="sr-only">People shown</span>
          <select value={scope} onChange={(e) => onScope(e.target.value as 'line' | 'everyone')} className={styles.scope}>
            <option value="line">Direct line</option>
            <option value="everyone">Everyone</option>
          </select>
        </label>
      </div>
    </div>
  );
}

const ANCESTOR = ['', 'parent', 'grandparent', 'great-grandparent', '2nd great-grandparent'];
const distance = (km: number) => `${(km >= 1000 ? Math.round(km / 100) * 100 : Math.round(km / 10) * 10).toLocaleString()} km`;

function Told({ journey: j, name }: { journey: Journey; name: (id: string) => string }) {
  const step = j.steps.find((s) => s.year === j.year) ?? j.steps[0];
  const [from, to] = [shortPlace(j.from.place), shortPlace(j.to.place)];
  return step.kind === 'life' ? (
    <>{name(step.id)}, born in {from}, dies in {to}, {distance(j.km)} away.</>
  ) : (
    <>{name(step.id)} is born in {to}. {name(step.ancestorId)}, a {ANCESTOR[step.generations]}, came from {from}, {distance(j.km)} away.</>
  );
}

function JourneyCard({ journey: j, treeId, name, onClose }: { journey: Journey; treeId: string; name: (id: string) => string; onClose: () => void }) {
  const who = (id: string) => <PersonLink id={id} treeId={treeId} name={name} />;
  const line = (s: Step) =>
    s.kind === 'life' ? <>{who(s.id)} was born in the first place and died in the second{s.year ? ` in ${s.year}` : ''}</>
      : <>{who(s.ancestorId)}, {ANCESTOR[s.generations]} of {who(s.id)}{s.year ? `, born ${s.year}` : ''}</>;
  return (
    <div>
      <Close onClose={onClose} />
      <p className="pr-8 text-xs opacity-70">{j.year ? `By ${j.year}` : 'Year unknown'} · {distance(j.km)}</p>
      <h2 className="mt-0.5 pr-8 font-serif text-xl leading-snug">{shortPlace(j.from.place)} to {shortPlace(j.to.place)}</h2>
      <ul className="mt-3 space-y-2 text-sm">
        {j.steps.slice(0, 12).map((s) => <li key={s.kind + s.id + (s.kind === 'birth' ? s.ancestorId : '')} className="leading-snug">{line(s)}</li>)}
        {j.steps.length > 12 && <li className="opacity-70">and {j.steps.length - 12} more</li>}
      </ul>
      <p className="mt-3 text-xs opacity-70">The line joins two recorded places. The route and the exact year of the move are not known.</p>
    </div>
  );
}

function DotCard({ dot, treeId, name, index, getLifespanLabel, onClose }: { dot: PlaceDot; treeId: string; name: (id: string) => string; index: FamilyIndex; getLifespanLabel: FamilyMapViewProps['getLifespanLabel']; onClose: () => void }) {
  return (
    <div>
      <Close onClose={onClose} />
      <h2 className="pr-8 font-serif text-xl leading-snug">{shortPlace(dot.place)}</h2>
      {dot.precision !== 'town' && <p className="text-xs opacity-70">Only the {dot.precision === 'country' ? 'country' : 'county or region'} is recorded.</p>}
      {([['Born here', dot.births], ['Came from elsewhere, died here', dot.deaths]] as const).map(([title, people]) => people.length > 0 && (
        <section key={title} className="mt-3">
          <h3 className="text-xs opacity-70">{title}</h3>
          <ul className="mt-1 space-y-1.5 text-sm">
            {people.slice(0, 40).map(({ id }) => (
              <li key={id} className="flex justify-between gap-3"><PersonLink id={id} treeId={treeId} name={name} /><span className="shrink-0 tabular-nums opacity-70">{getLifespanLabel(index.byId.get(id)!)}</span></li>
            ))}
            {people.length > 40 && <li className="opacity-70">and {people.length - 40} more</li>}
          </ul>
        </section>
      ))}
    </div>
  );
}

const Close = ({ onClose }: { onClose: () => void }) => (
  <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-2 grid size-9 place-items-center rounded-full text-xl opacity-70 hover:opacity-100">×</button>
);

const PersonLink = ({ id, treeId, name }: { id: string; treeId: string; name: (id: string) => string }) => (
  <Link href={`/person/${id}?tree=${treeId}`} className="font-medium text-emerald-800 hover:underline dark:text-emerald-300">{name(id)}</Link>
);

/** Names for the busiest places that fit without covering each other. */
function placeLabels(dots: PlaceDot[], k: number): Set<string> {
  const taken: [number, number, number][] = [];
  const shown = new Set<string>();
  for (const d of dots) {
    const [x, y] = project(d.point).map((v) => v * k);
    const half = d.place.split(',')[0].length * 3.4 + 6;
    if (taken.some(([tx, ty, th]) => Math.abs(tx - x) < half + th && Math.abs(ty - y) < 20)) continue;
    taken.push([x, y, half]);
    shown.add(d.key);
  }
  return shown;
}
