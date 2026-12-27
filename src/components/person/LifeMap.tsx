'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { geoMercator } from 'd3-geo';
import { MapBase, MapCredit } from '@/components/tree/map/MapBase';
import type { LocatedPlace, Point } from '@/lib/geo/places';
import mapStyles from '@/components/tree/map/map.module.css';
import styles from './person.module.css';

const SIZE = 1000;
const projection = geoMercator().scale(SIZE / (2 * Math.PI)).translate([SIZE / 2, SIZE / 2]);
const project = ([lat, lon]: Point) => projection([lon, Math.max(-75, Math.min(78, lat))]) as [number, number];

export interface LifeStop {
  /** The event that first put them here. */
  key: string;
  place: string;
  at: LocatedPlace;
}

interface LifeMapProps {
  stops: LifeStop[];
  /** Which stop the reader has reached, or null for the whole life. */
  current: number | null;
  label: string;
}

/** One life drawn on the map. The view follows the reader from place to place. */
export function LifeMap({ stops, current, label }: LifeMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const seen = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, []);

  const points = useMemo(() => stops.map((s) => project(s.at.point)), [stops]);
  const view = useMemo(() => {
    if (!size) return null;
    // A move shows both ends; standing still shows the surroundings.
    const shown = current === null ? points : points.slice(Math.max(0, current - 1), current + 1);
    const [xs, ys] = [shown.map((p) => p[0]), shown.map((p) => p[1])];
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const k = Math.min(70, (size.w - 110) / Math.max(1, x1 - x0), (size.h - 110) / Math.max(1, y1 - y0));
    return { k, x: size.w / 2 - (k * (x0 + x1)) / 2, y: size.h / 2 - (k * (y0 + y1)) / 2 };
  }, [size, points, current]);

  // Where you are is named first; neighbours only when there is room.
  const named = useMemo(() => {
    const shown: number[] = [];
    if (!view) return shown;
    const order = current === null ? points.map((_, i) => i) : [current, current - 1].filter((i) => i >= 0);
    for (const i of order) {
      const clear = shown.every((j) => Math.abs(points[i][0] - points[j][0]) * view.k > 90 || Math.abs(points[i][1] - points[j][1]) * view.k > 26);
      if (clear) shown.push(i);
    }
    return shown;
  }, [view, points, current]);

  return (
    <div ref={box} className={`${mapStyles.sea} relative size-full overflow-hidden rounded-3xl`}>
      {view && (
        <svg className="size-full" role="img" aria-label={label}>
          <g className={styles.camera} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, '--k': view.k } as React.CSSProperties}>
            <MapBase projection={projection} />
            {points.slice(1).map(([x2, y2], i) => {
              const [x1, y1] = points[i];
              return (
                <path
                  key={stops[i + 1].key}
                  d={`M${x1},${y1}Q${(x1 + x2) / 2 + (y2 - y1) * 0.18},${(y1 + y2) / 2 - (x2 - x1) * 0.18} ${x2},${y2}`}
                  pathLength={1}
                  data-on={current === null || i + 1 <= current}
                  className={styles.move}
                />
              );
            })}
            {points.map(([x, y], i) => {
              const here = i === current;
              const town = stops[i].at.precision === 'town';
              return (
                <g key={stops[i].key} transform={`translate(${x} ${y})`}>
                  <g className={styles.stop} data-on={current === null || i <= current}>
                    {here && <circle r={15} className={styles.halo} />}
                    <circle r={here ? 6.5 : 4.5} fill={town ? 'var(--mark)' : 'var(--land)'} stroke={town ? 'var(--land)' : 'var(--mark)'} strokeWidth={town ? 1.5 : 2.2} />
                    {named.includes(i) && (
                      <text y={here ? -18 : -11} className={mapStyles.label}>{stops[i].place.split(',')[0]}</text>
                    )}
                  </g>
                </g>
              );
            })}
          </g>
        </svg>
      )}
      <MapCredit className="absolute right-4 bottom-2 text-gray-700 dark:text-gray-300" />
    </div>
  );
}
