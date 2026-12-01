'use client';

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { select } from 'd3-selection';
import { zoom as d3Zoom, zoomIdentity, type ZoomBehavior } from 'd3-zoom';
import 'd3-transition';
import type { Person } from '@/lib/types';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import { ahnentafelTitle, arcPath, layoutFan, wedgeLabelPlacement, type FanWedge } from '@/lib/tree/fanChart';
import { birthYearOf, deathYearOf } from '@/lib/tree/search';

interface FanChartProps {
  index: FamilyIndex;
  rootId: string;
  generations: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onRecenter: (id: string) => void;
  /** Called when an empty wedge is chosen, with the person missing that parent. */
  onUnknown?: (childId: string, ahnentafel: number) => void;
}

// One hue per grandparent line, so each quarter of the fan reads as a branch.
const BRANCH_FILL = [
  'fill-sky-100 dark:fill-sky-900/50',
  'fill-teal-100 dark:fill-teal-900/50',
  'fill-amber-100 dark:fill-amber-900/40',
  'fill-rose-100 dark:fill-rose-900/40',
];
const PARENT_FILL = ['fill-sky-200 dark:fill-sky-800/60', 'fill-rose-200 dark:fill-rose-800/50'];

function fillFor(w: FanWedge): string {
  if (w.generation === 0) return 'fill-emerald-600';
  if (w.generation === 1) return PARENT_FILL[w.ahnentafel - 2];
  const branch = (w.ahnentafel >> (w.generation - 2)) - 4;
  return BRANCH_FILL[branch];
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text;
}

function years(person: Person): string {
  const b = birthYearOf(person);
  const d = deathYearOf(person);
  if (b === null && d === null) return '';
  return `${b ?? '?'}–${d ?? (person.isLiving ? '' : '?')}`;
}

/**
 * Ancestor fan chart. Each quarter is one grandparent's line; empty wedges
 * mark ancestors the tree does not know yet. Pans and zooms with d3-zoom
 * without re-rendering React.
 */
export function FanChart({ index, rootId, generations, selectedId, onSelect, onRecenter, onUnknown }: FanChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const groupRef = useRef<SVGGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const fan = useMemo(() => layoutFan(index, rootId, generations), [index, rootId, generations]);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const svg = select(svgEl);
    const behavior = d3Zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.15, 4])
      .on('zoom', (event) => groupRef.current?.setAttribute('transform', event.transform.toString()));
    zoomRef.current = behavior;
    svg.call(behavior).on('dblclick.zoom', null);
    return () => {
      svg.on('.zoom', null);
      zoomRef.current = null;
    };
  }, []);

  const fit = useCallback(
    (duration = 400) => {
      const svgEl = svgRef.current;
      const behavior = zoomRef.current;
      if (!svgEl || !behavior || !fan.radius) return;
      const { width, height } = svgEl.getBoundingClientRect();
      // The fan is open at the bottom: its height is about 1.7 radii.
      const k = Math.max(0.15, Math.min(1.6, (width - 40) / (fan.radius * 2), (height - 40) / (fan.radius * 1.72)));
      const tx = width / 2;
      const ty = height / 2 + fan.radius * 0.14 * k;
      select(svgEl).transition().duration(duration).call(behavior.transform, zoomIdentity.translate(tx, ty).scale(k));
    },
    [fan.radius]
  );

  useEffect(() => {
    fit(0);
    const svgEl = svgRef.current;
    if (!svgEl || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => fit(0));
    observer.observe(svgEl);
    return () => observer.disconnect();
  }, [fit]);

  const zoomBy = (factor: number) => {
    const svgEl = svgRef.current;
    if (svgEl && zoomRef.current) select(svgEl).transition().duration(250).call(zoomRef.current.scaleBy, factor);
  };

  const buttonClass =
    'flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 shadow-sm hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700';

  return (
    <div className="relative h-full w-full overflow-hidden">
      <svg ref={svgRef} className="h-full w-full cursor-grab touch-none select-none active:cursor-grabbing" role="group" aria-label="Fan chart of ancestors">
        <g ref={groupRef}>
          {fan.wedges.map((w) => {
            const person = w.id ? index.byId.get(w.id) : undefined;
            const selected = !!w.id && w.id === selectedId;
            const d = arcPath(w.innerRadius, w.outerRadius, w.startAngle, w.endAngle);
            const label = wedgeLabelPlacement(w);
            const title = ahnentafelTitle(w.ahnentafel, person?.gender);
            if (!person) {
              const child = w.childId ? index.byId.get(w.childId) : undefined;
              const missing = w.ahnentafel % 2 === 0 ? 'father' : 'mother';
              return (
                <g
                  key={w.ahnentafel}
                  role="button"
                  tabIndex={0}
                  aria-label={`Unknown ${missing} of ${child ? `${child.firstName} ${child.lastName}` : 'this person'}`}
                  className="cursor-pointer focus:outline-none"
                  onClick={(e) => { e.stopPropagation(); if (w.childId) onUnknown?.(w.childId, w.ahnentafel); }}
                  onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && w.childId) onUnknown?.(w.childId, w.ahnentafel); }}
                >
                  <title>{`${title}: unknown ${missing} of ${child?.firstName ?? 'this person'}`}</title>
                  <path d={d} className="fill-gray-50 stroke-gray-300 hover:fill-emerald-50 dark:fill-gray-900/40 dark:stroke-gray-600 dark:hover:fill-emerald-900/30" strokeDasharray="4,3" strokeWidth={1} />
                  {w.generation <= 5 && (
                    <text x={label.x} y={label.y} transform={`rotate(${label.rotate} ${label.x} ${label.y})`} textAnchor="middle" dominantBaseline="middle" className="pointer-events-none fill-gray-400 text-[16px] dark:fill-gray-500">
                      +
                    </text>
                  )}
                </g>
              );
            }
            const name = w.generation === 0 ? person.firstName : `${person.firstName} ${person.lastName}`.trim();
            const ringWidth = w.outerRadius - w.innerRadius;
            const arcLen = (w.endAngle - w.startAngle) * ((w.innerRadius + w.outerRadius) / 2);
            const room = label.radial ? ringWidth - 8 : Math.min(arcLen, 220) - 8;
            const fontSize = w.generation === 0 ? 14 : w.generation <= 2 ? 12.5 : w.generation <= 4 ? 11 : 9.5;
            const maxChars = Math.max(3, Math.floor(room / (fontSize * 0.56)));
            const showYears = w.generation === 0 || (!label.radial && w.generation <= 4) || (label.radial && arcLen > fontSize * 2.4);
            const lifespan = years(person);
            return (
              <g
                key={w.ahnentafel}
                role="button"
                tabIndex={0}
                aria-label={`${title}: ${person.firstName} ${person.lastName}${lifespan ? `, ${lifespan}` : ''}`}
                aria-pressed={selected}
                className="group cursor-pointer focus:outline-none"
                onClick={(e) => { e.stopPropagation(); onSelect(selected ? null : person.id); }}
                onDoubleClick={(e) => { e.stopPropagation(); onRecenter(person.id); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelect(selected ? null : person.id);
                }}
              >
                <title>{`${title}: ${person.firstName} ${person.lastName}${lifespan ? ` (${lifespan})` : ''}`}</title>
                <path
                  d={d}
                  className={`${fillFor(w)} ${selected ? 'stroke-emerald-600 dark:stroke-emerald-400' : 'stroke-white dark:stroke-gray-900'} transition-opacity group-hover:opacity-80 group-focus-visible:opacity-80`}
                  strokeWidth={selected ? 3 : 1.5}
                />
                <text
                  transform={`rotate(${label.rotate} ${label.x} ${label.y})`}
                  x={label.x}
                  y={label.y}
                  textAnchor="middle"
                  className={`pointer-events-none ${w.generation === 0 ? 'fill-white font-semibold' : 'fill-gray-800 dark:fill-gray-100'}`}
                  style={{ fontSize }}
                >
                  <tspan x={label.x} dy={showYears && lifespan ? '-0.2em' : '0.35em'} className="font-medium">{truncate(name, maxChars)}</tspan>
                  {showYears && lifespan && (
                    <tspan x={label.x} dy="1.25em" className={w.generation === 0 ? 'fill-emerald-50' : 'fill-gray-500 dark:fill-gray-400'} style={{ fontSize: fontSize - 1.5 }}>
                      {lifespan}
                    </tspan>
                  )}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
      <div className="absolute bottom-4 right-4 flex flex-col gap-2">
        <button type="button" className={buttonClass} onClick={() => zoomBy(1.4)} aria-label="Zoom in" title="Zoom in">+</button>
        <button type="button" className={buttonClass} onClick={() => zoomBy(1 / 1.4)} aria-label="Zoom out" title="Zoom out">−</button>
        <button type="button" className={buttonClass} onClick={() => fit()} aria-label="Fit chart" title="Fit whole chart">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4" />
          </svg>
        </button>
      </div>
      <FanCompleteness completeness={fan.completeness} />
    </div>
  );
}

function FanCompleteness({ completeness }: { completeness: { generation: number; known: number; possible: number }[] }) {
  const rows = completeness.filter((c) => c.generation > 0);
  if (rows.length === 0) return null;
  return (
    <div className="absolute bottom-4 left-4 hidden w-56 rounded-xl border border-gray-200 bg-white/90 p-3 text-xs shadow-sm backdrop-blur sm:block dark:border-gray-700 dark:bg-gray-800/90">
      <div className="mb-2 font-semibold text-gray-700 dark:text-gray-200">Ancestors found</div>
      <ul className="space-y-1.5">
        {rows.map((c) => {
          const pct = Math.round((c.known / c.possible) * 100);
          return (
            <li key={c.generation} className="flex items-center gap-2">
              <span className="w-24 shrink-0 text-gray-500 dark:text-gray-400">{generationName(c.generation)}</span>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
                <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
              </span>
              <span className="w-12 shrink-0 text-right tabular-nums text-gray-600 dark:text-gray-300">{c.known}/{c.possible}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function generationName(generation: number): string {
  if (generation === 1) return 'Parents';
  if (generation === 2) return 'Grandparents';
  if (generation === 3) return 'Great-grand.';
  return `${generation - 2}× great-grand.`;
}
