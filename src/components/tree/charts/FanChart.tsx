'use client';

import { memo, useCallback, useEffect, useMemo, useRef, type RefObject } from 'react';
import { select } from 'd3-selection';
import { zoom as d3Zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import 'd3-transition';
import type { Person } from '@/lib/types';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import {
  ahnentafelTitle,
  arcPath,
  fitFan,
  layoutFan,
  MAX_FAN_GENERATIONS,
  wedgeLabelPlacement,
  type FanWedge,
} from '@/lib/tree/fanChart';
import { isRenderableImageUrl } from '@/lib/utils/imageUrl';
import styles from './fan.module.css';

export interface FanCamera {
  rootId: string;
  generations: number;
  radius: number;
  transform: ZoomTransform;
  width: number;
  height: number;
}

interface FanChartProps {
  index: FamilyIndex;
  rootId: string;
  generations: number;
  onGenerations: (count: number) => void;
  onSelect: (wedge: FanWedge) => void;
  getLifespanLabel: (person: Person) => string;
  camera: RefObject<FanCamera | null>;
  layoutPicker: React.ReactNode;
}

const branches = ['#dcc39a', '#b3d1a4', '#a3c3d6', '#dfb1a6'];

export function generationName(generation: number): string {
  if (generation === 1) return 'Parents';
  if (generation === 2) return 'Grandparents';
  if (generation === 3) return 'Great-grand.';
  return `${generation - 2}× great-grand.`;
}

function branchColor(w: FanWedge) {
  const line = w.generation === 1 ? (w.ahnentafel - 2) * 2 : (w.ahnentafel >> (w.generation - 2)) - 4;
  return branches[line];
}

function shorten(name: string, max: number) {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

function Label({ wedge: w, person, years }: { wedge: FanWedge; person?: Person; years: string }) {
  const { x, y, rotate, radial } = wedgeLabelPlacement(w);
  const arc = ((w.endAngle - w.startAngle) * (w.innerRadius + w.outerRadius)) / 2;
  const thickness = w.outerRadius - w.innerRadius;
  const room = (radial ? thickness : Math.min(arc, 235)) - 10;
  const name = person ? `${person.firstName} ${person.lastName}`.trim() : '+';
  const size = Math.min(
    w.generation <= 2 ? 20 : 15,
    (radial ? arc : thickness) * 0.62,
    Math.max(10, room / (name.length * 0.55))
  );
  if (size < 1.5) return null;
  const max = Math.floor(room / (size * 0.54));
  const showYears = years && (!radial || arc > size * 2.2);
  const level = w.generation <= 2 ? 'near' : size >= 10 ? 'middle' : size >= 5 ? 'far' : 'fine';
  // Shown when the whole chart is in view: just a first name, large enough to read, where one fits.
  const first = person?.firstName.split(' ')[0] ?? '';
  const largest = w.generation <= 2 ? 30 : 25;
  const shortSize = Math.min(largest, Math.max(19, room / (first.length * 0.58)));
  const letters = Math.floor(room / (shortSize * 0.56));
  const short = first && (radial ? arc : thickness) > shortSize * 1.25 && letters >= Math.min(5, first.length)
    ? shorten(first, letters)
    : null;
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate})`} data-level={level} className={styles.label}>
      {short && <text className={styles.short} fontSize={shortSize} dy=".32em">{short}</text>}
      <text className={styles.full} fontSize={size} dy={showYears ? '-.1em' : '.32em'}>
        {shorten(name, max)}
        {showYears && (
          <tspan x="0" dy="1.45em" fontSize={size * 0.72} opacity=".75">
            {shorten(years, Math.floor(max * 1.3))}
          </tspan>
        )}
      </text>
    </g>
  );
}

function Portrait({ person, years }: { person: Person; years: string }) {
  return (
    <g textAnchor="middle" className={`font-serif ${styles.portrait}`}>
      <rect x="-43" y="-48" width="86" height="96" rx="8" fill="white" />
      {isRenderableImageUrl(person.profilePhotoUrl) ? (
        <image
          href={person.profilePhotoUrl}
          x="-40"
          y="-45"
          width="80"
          height="90"
          preserveAspectRatio="xMidYMid slice"
        />
      ) : (
        <>
          <rect x="-40" y="-45" width="80" height="90" rx="6" fill="#e7e8dc" />
          <text y="11" fontSize="34" fontStyle="italic" fill="#525c46">
            {person.firstName[0]}
            {person.lastName[0]}
          </text>
        </>
      )}
      <text y="70" fontSize="18" fill="currentColor">
        {shorten(`${person.firstName} ${person.lastName}`, 22)}
      </text>
      <text y="88" fontSize="13" opacity=".8" fill="currentColor">
        {years}
      </text>
    </g>
  );
}

const PHONE_ZOOM = 0.3;
const motion = (ms: number) => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms);

export function FanChart({
  index,
  rootId,
  generations,
  onGenerations,
  onSelect,
  getLifespanLabel,
  camera,
  layoutPicker,
}: FanChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const groupRef = useRef<SVGGElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const percentRef = useRef<HTMLOutputElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const fan = useMemo(() => layoutFan(index, rootId, generations), [index, rootId, generations]);

  const fit = useCallback(
    (animate: boolean, whole = true) => {
      const el = svgRef.current;
      const zoom = zoomRef.current;
      if (!el || !zoom || !fan.radius) return;
      const { width, height } = el.getBoundingClientRect();
      let { x, y, k } = fitFan(width, height, fan.radius);
      // On a phone the whole of a deep tree is unreadable, so open on the nearest generations instead.
      if (!whole && width < 600 && k < PHONE_ZOOM) ({ x, y, k } = { x: width / 2, y: height * 0.64, k: PHONE_ZOOM });
      const transform = zoomIdentity.translate(x, y).scale(k);
      const svg = select(el).interrupt();
      if (animate) svg.transition().duration(motion(560)).call(zoom.transform, transform);
      else svg.call(zoom.transform, transform);
    },
    [fan.radius]
  );

  useEffect(() => {
    const el = svgRef.current!;
    const svg = select(el);
    let { width, height } = el.getBoundingClientRect();
    // Keep pan/zoom off React's render path, even across thousands of sectors.
    const zoom = d3Zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.02, 32])
      .clickDistance(4)
      .on('zoom', ({ transform }: { transform: ZoomTransform }) => {
        groupRef.current?.setAttribute('transform', transform.toString());
        if (tipRef.current) tipRef.current.hidden = true;
        const k = transform.k;
        const detail = k < 0.45 ? 'overview' : k < 0.8 ? 'middle' : k < 1.8 ? 'far' : 'fine';
        if (el.dataset.detail !== detail) el.dataset.detail = detail;
        if (percentRef.current) percentRef.current.value = `${Math.round(k * 100)}%`;
        camera.current = { rootId, generations, radius: fan.radius, transform, width, height };
      });
    zoomRef.current = zoom;
    svg.call(zoom).on('dblclick.zoom', null);
    const saved = camera.current;
    if (
      saved &&
      saved.rootId === rootId &&
      saved.generations === generations &&
      saved.radius === fan.radius &&
      saved.width === width &&
      saved.height === height
    ) {
      svg.call(zoom.transform, saved.transform);
    } else fit(saved?.rootId === rootId && saved.generations === generations && saved.width === width, false);
    const observer = new ResizeObserver(() => {
      const size = el.getBoundingClientRect();
      if (size.width === width && size.height === height) return;
      ({ width, height } = size);
      fit(false, false);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      svg.interrupt().on('.zoom', null);
      zoomRef.current = null;
    };
  }, [camera, rootId, generations, fit, fan.radius]);

  const zoomBy = (factor: number) => {
    if (svgRef.current && zoomRef.current) {
      select(svgRef.current).transition().duration(motion(230)).call(zoomRef.current.scaleBy, factor);
    }
  };

  return (
    <>
      <svg
        ref={svgRef}
        className={`${styles.chart} h-full w-full cursor-grab touch-none select-none active:cursor-grabbing`}
        role="group"
        aria-label="Fan chart of ancestors"
        aria-describedby="fan-instructions"
      >
        <desc id="fan-instructions">Use the arrow keys to move through generations and Enter to inspect a person.</desc>
        <g ref={groupRef}>
          <FanSectors
            wedges={fan.wedges}
            index={index}
            onSelect={onSelect}
            getLifespanLabel={getLifespanLabel}
            tipRef={tipRef}
          />
        </g>
      </svg>
      <div
        ref={tipRef}
        hidden
        aria-hidden
        className="pointer-events-none fixed max-w-[80vw] truncate rounded-full bg-stone-900 px-3 py-1.5 text-sm text-white"
      />
      {fan.truncated && (
        <p role="status" className="absolute inset-x-4 top-20 text-center text-xs">
          Showing {fan.completeness.length} generations. Center on an ancestor to see more.
        </p>
      )}
      <div className={styles.controls}>
        <label className={`${styles.pill} ${styles.depth}`}>
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            aria-hidden
          >
            <path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5" />
          </svg>
          <span aria-hidden>{generations === MAX_FAN_GENERATIONS ? 'All' : `${generations} gen.`} ⌄</span>
          <select aria-label="Generations" value={generations} onChange={(e) => onGenerations(Number(e.target.value))}>
            {Array.from({ length: MAX_FAN_GENERATIONS - 1 }, (_, i) => (
              <option key={i} value={i + 2}>
                {i + 2 === MAX_FAN_GENERATIONS ? 'All generations' : `${i + 2} generations`}
              </option>
            ))}
          </select>
        </label>
        {layoutPicker}
        <div className={styles.pill}>
          <button type="button" onClick={() => zoomBy(1 / 1.45)} aria-label="Zoom out">
            −
          </button>
          <output aria-live="off" aria-label="Zoom" className="min-w-10 text-center tabular-nums" ref={percentRef} />
          <button type="button" onClick={() => zoomBy(1.45)} aria-label="Zoom in">
            +
          </button>
        </div>
        <button
          type="button"
          className={styles.pill}
          onClick={() => fit(true)}
          aria-label="Fit chart"
          title="Fit whole chart"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            aria-hidden
          >
            <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
          </svg>
        </button>
      </div>
      <details className={styles.completeness}>
        <summary>Ancestors found</summary>
        {fan.completeness.slice(1).map(({ generation, known, possible }) => (
          <div key={generation} className="flex justify-between gap-5 py-0.5 tabular-nums">
            <span>{generationName(generation)}</span>
            <span>
              {known}/{possible.toLocaleString()}
            </span>
          </div>
        ))}
      </details>
    </>
  );
}

// Opening the drawer should not re-render thousands of SVG paths.
const FanSectors = memo(function FanSectors({
  wedges,
  index,
  onSelect,
  getLifespanLabel,
  tipRef,
}: Pick<FanChartProps, 'index' | 'onSelect' | 'getLifespanLabel'> & {
  wedges: FanWedge[];
  tipRef: RefObject<HTMLDivElement | null>;
}) {
  return wedges.map((w) => {
    const person = w.id ? index.byId.get(w.id) : undefined;
    const child = w.childId ? index.byId.get(w.childId) : undefined;
    const years = person ? getLifespanLabel(person) : '';
    const name = person
      ? `${person.firstName} ${person.lastName}`
      : `Unknown ${w.ahnentafel % 2 ? 'mother' : 'father'} of ${child?.firstName} ${child?.lastName}`;
    const relationship = w.generation === 0 ? 'Chart center' : ahnentafelTitle(w.ahnentafel, person?.gender);
    const title = person ? `${relationship}: ${name} ${years}` : name;
    const activate = () => {
      if (tipRef.current) tipRef.current.hidden = true;
      onSelect(w);
    };
    return (
      <g
        key={w.ahnentafel}
        role="button"
        tabIndex={w.generation === 0 ? 0 : -1}
        aria-label={title}
        className={styles.wedge}
        onClick={activate}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            activate();
            return;
          }
          // Keep the entire chart one tab stop, even with thousands of ancestors.
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
          event.preventDefault();
          const previous = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
          const target = previous ? event.currentTarget.previousElementSibling : event.currentTarget.nextElementSibling;
          if (target instanceof SVGElement) target.focus({ preventScroll: true });
        }}
        onPointerMove={(event) => {
          const tip = tipRef.current;
          if (!tip || event.buttons || event.pointerType !== 'mouse') return;
          tip.hidden = false;
          if (tip.textContent !== name) tip.textContent = name;
          tip.style.left = `${Math.max(8, Math.min(event.clientX - tip.offsetWidth / 2, window.innerWidth - tip.offsetWidth - 8))}px`;
          tip.style.top = `${event.clientY < 52 ? event.clientY + 18 : event.clientY - 42}px`;
        }}
        onPointerLeave={() => {
          if (tipRef.current) tipRef.current.hidden = true;
        }}
      >
        {w.generation === 0 && person ? (
          <Portrait person={person} years={years} />
        ) : (
          <>
            <path
              d={arcPath(w.innerRadius, w.outerRadius, w.startAngle, w.endAngle)}
              fill={branchColor(w)}
              fillOpacity={person ? Math.max(0.52, 1 - (w.generation - 1) * 0.032) : 0.09}
              stroke={person ? '#fff' : 'currentColor'}
              strokeOpacity={person ? 0.76 : 0.18}
              strokeWidth={person ? Math.min(1, (w.endAngle - w.startAngle) * w.innerRadius * 0.12) : 0.7}
              strokeDasharray={person ? undefined : '4 5'}
            />
            <Label wedge={w} person={person} years={years} />
          </>
        )}
      </g>
    );
  });
});
