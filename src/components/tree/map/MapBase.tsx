'use client';

import { memo, useEffect, useState } from 'react';
import { geoPath, type GeoProjection } from 'd3-geo';
import { feature, mesh } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import styles from './map.module.css';

type World = Topology<{ countries: GeometryCollection; land: GeometryCollection }>;
type States = Topology<{ states: GeometryCollection }>;
interface Shapes { land: string; borders: string; states: string }

let shapes: Promise<Shapes> | null = null;

/** Coastlines and borders ship with the app, so no map service learns where the family lived. */
function loadShapes(projection: GeoProjection): Promise<Shapes> {
  shapes ??= Promise.all([import('world-atlas/countries-50m.json'), import('us-atlas/states-10m.json')]).then(([w, s]) => {
    const world = w.default as unknown as World;
    const states = s.default as unknown as States;
    const path = geoPath(projection).digits(3);
    return {
      land: path(feature(world, world.objects.land)) ?? '',
      borders: path(mesh(world, world.objects.countries, (a, b) => a !== b)) ?? '',
      states: path(mesh(states, states.objects.states, (a, b) => a !== b)) ?? '',
    };
  }).catch((error: unknown) => { shapes = null; throw error; });
  return shapes;
}

export const MapBase = memo(function MapBase({ projection }: { projection: GeoProjection }) {
  const [base, setBase] = useState<Shapes | null>(null);
  useEffect(() => {
    let live = true;
    // Without coastlines the dots and arcs still work.
    loadShapes(projection).then((s) => live && setBase(s), () => undefined);
    return () => { live = false; };
  }, [projection]);
  if (!base) return null;
  return (
    <g aria-hidden>
      <path d={base.land} className={styles.land} />
      <path d={base.states} className={styles.states} />
      <path d={base.borders} className={styles.borders} />
    </g>
  );
});

const DATA = [
  ['GeoNames', 'https://www.geonames.org'],
  ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'],
  ['Natural Earth', 'https://www.naturalearthdata.com'],
] as const;

/** The place list needs its source named wherever a map is shown. */
export function MapCredit({ className = '' }: { className?: string }) {
  const [geonames, license, earth] = DATA.map(([label, href]) => (
    <a key={href} href={href} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">{label}</a>
  ));
  return <p className={`text-[11px] ${className}`}>Places: {geonames}, {license}. Map: {earth}</p>;
}
