import type { Person } from '@/lib/types';
import { chartParents, type FamilyIndex } from './familyIndex';
import { birthYearOf, REGION_ALIASES } from './search';

const US_STATES = new Set([
  'alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut', 'delaware',
  'district of columbia', 'florida', 'georgia', 'hawaii', 'idaho', 'illinois', 'indiana', 'iowa',
  'kansas', 'kentucky', 'louisiana', 'maine', 'maryland', 'massachusetts', 'michigan', 'minnesota',
  'mississippi', 'missouri', 'montana', 'nebraska', 'nevada', 'new hampshire', 'new jersey',
  'new mexico', 'new york', 'north carolina', 'north dakota', 'ohio', 'oklahoma', 'oregon',
  'pennsylvania', 'rhode island', 'south carolina', 'south dakota', 'tennessee', 'texas', 'utah',
  'vermont', 'virginia', 'washington', 'west virginia', 'wisconsin', 'wyoming',
]);

export interface PlaceParts {
  country: string;
  /** State, province, or county: the part just above the town. */
  region: string | null;
}

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

/** Country and region of a free-text place ("Lowell, Middlesex, Massachusetts, USA"). */
export function placeParts(place: string | null | undefined): PlaceParts | null {
  const parts = (place ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const last = parts[parts.length - 1];
  const alias = REGION_ALIASES[last.toLowerCase()];
  if (US_STATES.has(last.toLowerCase())) return { country: 'USA', region: titleCase(last.toLowerCase()) };
  const country = alias ?? last;
  const region = parts.length >= 2 ? parts[parts.length - 2] : null;
  return { country, region: region && region.toLowerCase() !== last.toLowerCase() ? region : null };
}

export interface JourneyAncestor {
  id: string;
  ahnentafel: number;
  birthYear: number | null;
  place: PlaceParts | null;
}

export interface JourneyGeneration {
  generation: number;
  ancestors: JourneyAncestor[];
  /** Birth countries in this generation, most common first. */
  countries: { country: string; count: number }[];
  firstYear: number | null;
  lastYear: number | null;
}

export interface Move {
  from: string;
  to: string;
  /** Child's birth year: the move happened before it. */
  year: number | null;
  parentId: string;
  childId: string;
}

export interface Journey {
  generations: JourneyGeneration[];
  /** Points on the direct line where a child was born in a different country from a parent. */
  moves: Move[];
}

/**
 * Where the home person's direct ancestors were born, one generation per
 * row, plus every place on the direct line where the family crossed a
 * border. Pedigree collapse is handled by visiting each ancestor once.
 */
export function ancestralJourney(index: FamilyIndex, homeId: string | null, maxGenerations = 8): Journey {
  const generations: JourneyGeneration[] = [];
  const moves: Move[] = [];
  if (!homeId || !index.byId.has(homeId)) return { generations, moves };
  const seen = new Set<string>();
  let level: { id: string; n: number }[] = [{ id: homeId, n: 1 }];
  for (let g = 0; g < maxGenerations && level.length; g++) {
    const ancestors: JourneyAncestor[] = [];
    const next: { id: string; n: number }[] = [];
    for (const { id, n } of level) {
      if (seen.has(id)) continue;
      seen.add(id);
      const person = index.byId.get(id)!;
      const place = placeParts(person.birthPlace);
      ancestors.push({ id, ahnentafel: n, birthYear: birthYearOf(person), place });
      const [father, mother] = chartParents(index, id);
      for (const [parentId, pn] of [[father, n * 2], [mother, n * 2 + 1]] as const) {
        if (!parentId) continue;
        next.push({ id: parentId, n: pn });
        const parentPlace = placeParts(index.byId.get(parentId)?.birthPlace);
        if (place && parentPlace && parentPlace.country !== place.country) {
          moves.push({ from: parentPlace.country, to: place.country, year: birthYearOf(person), parentId, childId: id });
        }
      }
    }
    if (ancestors.length === 0) break;
    const counts = new Map<string, number>();
    const years: number[] = [];
    for (const a of ancestors) {
      if (a.place) counts.set(a.place.country, (counts.get(a.place.country) ?? 0) + 1);
      if (a.birthYear !== null) years.push(a.birthYear);
    }
    generations.push({
      generation: g,
      ancestors: ancestors.sort((a, b) => a.ahnentafel - b.ahnentafel),
      countries: [...counts.entries()].map(([country, count]) => ({ country, count })).sort((a, b) => b.count - a.count || a.country.localeCompare(b.country)),
      firstYear: years.length ? Math.min(...years) : null,
      lastYear: years.length ? Math.max(...years) : null,
    });
    level = next;
  }
  return { generations, moves };
}

export interface Route {
  from: string;
  to: string;
  /** Children born at `to` with a parent born at `from`. */
  count: number;
  firstYear: number | null;
  lastYear: number | null;
  exampleChildIds: string[];
  scope: 'country' | 'region';
}

const label = (p: PlaceParts, scope: 'country' | 'region') =>
  scope === 'country' || !p.region ? p.country : `${p.region}, ${p.country}`;

/**
 * Family migration routes across the whole tree: for each child whose
 * birthplace differs from a parent's, one move from the parent's birth
 * country (or region, within a country) to the child's. Each child counts
 * once per distinct origin, so two immigrant parents from the same country
 * are one move.
 */
export function migrationRoutes(persons: Person[], index: FamilyIndex): Route[] {
  const routes = new Map<string, Route>();
  for (const child of persons) {
    const to = placeParts(child.birthPlace);
    if (!to) continue;
    const origins = new Map<string, { from: string; to: string; scope: 'country' | 'region' }>();
    for (const link of index.parents.get(child.id) ?? []) {
      if (link.pedigree !== 'birth') continue;
      const from = placeParts(index.byId.get(link.id)?.birthPlace);
      if (!from) continue;
      let scope: 'country' | 'region';
      if (from.country !== to.country) scope = 'country';
      else if (from.region && to.region && from.region !== to.region) scope = 'region';
      else continue;
      const f = label(from, scope);
      const t = label(to, scope);
      origins.set(`${f}→${t}`, { from: f, to: t, scope });
    }
    const year = birthYearOf(child);
    for (const [key, o] of origins) {
      const route = routes.get(key) ?? { ...o, count: 0, firstYear: null, lastYear: null, exampleChildIds: [] };
      route.count++;
      if (year !== null) {
        route.firstYear = route.firstYear === null ? year : Math.min(route.firstYear, year);
        route.lastYear = route.lastYear === null ? year : Math.max(route.lastYear, year);
      }
      if (route.exampleChildIds.length < 3) route.exampleChildIds.push(child.id);
      routes.set(key, route);
    }
  }
  return [...routes.values()].sort((a, b) => b.count - a.count || a.from.localeCompare(b.from));
}

export interface DecadeSeries {
  decades: number[];
  series: { country: string; counts: number[] }[];
  max: number;
}

/** Births per decade, split by birth country (top `top` countries, the rest as "Other"). */
export function birthsByDecade(persons: Person[], top = 6): DecadeSeries {
  const rows: { decade: number; country: string }[] = [];
  const totals = new Map<string, number>();
  for (const p of persons) {
    const year = birthYearOf(p);
    if (year === null) continue;
    const country = placeParts(p.birthPlace)?.country ?? 'Unknown place';
    rows.push({ decade: Math.floor(year / 10) * 10, country });
    totals.set(country, (totals.get(country) ?? 0) + 1);
  }
  if (rows.length === 0) return { decades: [], series: [], max: 0 };
  const keep = [...totals.entries()]
    .filter(([c]) => c !== 'Unknown place')
    .sort((a, b) => b[1] - a[1])
    .slice(0, top)
    .map(([c]) => c);
  const names = [...keep, ...(totals.size > keep.length ? ['Other'] : [])];
  const min = Math.min(...rows.map((r) => r.decade));
  const maxDecade = Math.max(...rows.map((r) => r.decade));
  const decades: number[] = [];
  for (let d = min; d <= maxDecade; d += 10) decades.push(d);
  const series = names.map((country) => ({ country, counts: decades.map(() => 0) }));
  const at = new Map(names.map((n, i) => [n, i]));
  for (const r of rows) {
    const i = at.get(keep.includes(r.country) ? r.country : 'Other');
    if (i !== undefined) series[i].counts[(r.decade - min) / 10]++;
  }
  const max = Math.max(...decades.map((_, i) => series.reduce((s, x) => s + x.counts[i], 0)));
  return { decades, series, max };
}
