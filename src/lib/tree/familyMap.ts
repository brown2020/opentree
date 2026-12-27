import type { Person } from '@/lib/types';
import { distanceKm, foldPlace, type LocatedPlace, type Point, type Precision } from '@/lib/geo/places';
import { chartParents, type FamilyIndex } from './familyIndex';
import { birthYearOf, deathYearOf } from './search';

/** Which grandparent's side someone is on: 0–3 from the father's father to the mother's mother. */
export type Side = 0 | 1 | 2 | 3 | null;

export interface PlaceDot {
  key: string;
  point: Point;
  precision: Precision;
  place: string;
  side: Side;
  /** Births here, earliest first. A year is null when neither the person nor a relative has one. */
  births: Moment[];
  /** People who died here but were born elsewhere. */
  deaths: Moment[];
}
interface Moment { id: string; year: number | null; side: Side }

/**
 * Evidence that the family moved: one person was born and died far apart, or
 * a child was born far from the nearest ancestor whose birthplace is known.
 */
export type Step =
  | { kind: 'life'; id: string; year: number | null }
  | { kind: 'birth'; ancestorId: string; generations: number; id: string; year: number | null };

export interface Journey {
  key: string;
  from: PlaceDot;
  to: PlaceDot;
  km: number;
  side: Side;
  steps: Step[];
  year: number | null;
}

export interface FamilyMap {
  dots: PlaceDot[];
  journeys: Journey[];
  firstYear: number | null;
  lastYear: number | null;
  placed: number;
  /** People with a birthplace that is not in the place list. */
  unplaced: string[];
}

const MIN_KM = 90;
const GENERATION = 30;
/** Past this many unknown birthplaces in a row, a line between two places says little. */
const MAX_GAP = 4;

/** Position on the direct line, breadth first, so a repeated ancestor keeps the nearest one. */
export function sidesOf(index: FamilyIndex, homeId: string): Map<string, Side> {
  const sides = new Map<string, Side>([[homeId, null]]);
  let level: { id: string; n: number; g: number }[] = [{ id: homeId, n: 1, g: 0 }];
  while (level.length > 0) {
    const next: typeof level = [];
    for (const { id, n, g } of level) {
      chartParents(index, id).forEach((parent, i) => {
        if (!parent || sides.has(parent)) return;
        // Past the grandparents only the quarter matters, so the number stops growing.
        const number = g < 2 ? n * 2 + i : n;
        sides.set(parent, (g === 0 ? i * 2 : number - 4) as Side);
        next.push({ id: parent, n: number, g: g + 1 });
      });
    }
    level = next;
  }
  return sides;
}

/** Where the family was born and every move between generations. `locate` returns null for unknown places. */
export function buildFamilyMap(index: FamilyIndex, homeId: string | null, scope: 'line' | 'everyone', locate: (place: string) => LocatedPlace | null): FamilyMap {
  const sides: Map<string, Side> = homeId && index.byId.has(homeId) ? sidesOf(index, homeId) : new Map();
  const people = scope === 'line' ? [...sides.keys()].map((id) => index.byId.get(id)!) : [...index.byId.values()];
  const year = (p: Person): number | null => {
    const own = birthYearOf(p);
    if (own !== null) return own;
    for (const { id } of index.parents.get(p.id) ?? []) {
      const parent = index.byId.get(id);
      const born = parent ? birthYearOf(parent) : null;
      if (born !== null) return born + GENERATION;
    }
    for (const id of index.children.get(p.id) ?? []) {
      const child = index.byId.get(id);
      const born = child ? birthYearOf(child) : null;
      if (born !== null) return born - GENERATION;
    }
    return null;
  };

  const dots = new Map<string, PlaceDot>();
  const dotOf = new Map<string, PlaceDot>();
  const unplaced = new Set<string>();
  const cache = new Map<string, LocatedPlace | null>();
  const find = (place: string | null | undefined): { place: string; found: LocatedPlace } | null => {
    const name = place?.trim();
    if (!name) return null;
    if (!cache.has(name)) cache.set(name, locate(name));
    const found = cache.get(name);
    if (!found) unplaced.add(name);
    return found ? { place: name, found } : null;
  };
  const dotAt = ({ place, found }: { place: string; found: LocatedPlace }) => {
    const key = found.point.map((v) => v.toFixed(1)).join(',');
    const dot = dots.get(key) ?? { key, point: found.point, precision: found.precision, place, side: null, births: [], deaths: [] };
    dots.set(key, dot);
    return dot;
  };
  let placed = 0;
  for (const person of people) {
    const born = find(person.birthPlace);
    if (!born) continue;
    placed++;
    const dot = dotAt(born);
    dot.births.push({ id: person.id, year: year(person), side: sides.get(person.id) ?? null });
    dotOf.set(person.id, dot);
  }

  const journeys = new Map<string, Journey>();
  const isMove = (from: { point: Point; precision: Precision; place: string }, to: typeof from) =>
    distanceKm(from.point, to.point) >= MIN_KM &&
    // "Ireland" next to "Cork, Ireland" is a less exact record, not a move.
    !((from.precision === 'country' || to.precision === 'country') && countryName(from.place) === countryName(to.place));
  const record = (from: PlaceDot, to: PlaceDot, side: Side, step: Step) => {
    const key = `${from.key}>${to.key}`;
    const journey = journeys.get(key) ?? { key, from, to, km: distanceKm(from.point, to.point), side, steps: [], year: null };
    journey.steps.push(step);
    if (step.year !== null) journey.year = Math.min(journey.year ?? step.year, step.year);
    journeys.set(key, journey);
  };
  for (const person of people) {
    const home = dotOf.get(person.id);
    const died = home && find(person.deathPlace);
    if (home && died && isMove(home, { ...died.found, place: died.place })) {
      const end = dotAt(died);
      const when = deathYearOf(person);
      const side = sides.get(person.id) ?? null;
      end.deaths.push({ id: person.id, year: when, side });
      record(home, end, side, { kind: 'life', id: person.id, year: when });
    }
    if (!home) continue;
    const seen = new Set<PlaceDot>();
    let level = [person.id];
    for (let generations = 1; generations <= MAX_GAP && level.length > 0; generations++) {
      const next: string[] = [];
      for (const id of level) {
        for (const link of index.parents.get(id) ?? []) {
          if (link.pedigree !== 'birth') continue;
          const start = dotOf.get(link.id);
          if (!start) { next.push(link.id); continue; }
          if (start === home || seen.has(start) || !isMove(start, home)) continue;
          seen.add(start);
          record(start, home, sides.get(link.id) ?? null, { kind: 'birth', ancestorId: link.id, generations, id: person.id, year: year(person) });
        }
      }
      level = next;
    }
  }
  const byYear = (a: { year: number | null }, b: { year: number | null }) => (a.year ?? Infinity) - (b.year ?? Infinity) || 0;
  for (const dot of dots.values()) {
    dot.births.sort(byYear);
    dot.deaths.sort(byYear);
    dot.side = [...dot.births, ...dot.deaths].find((b) => b.side !== null)?.side ?? null;
  }
  const years = [...dots.values()].flatMap((d) => [...d.births, ...d.deaths].map((b) => b.year)).filter((y): y is number => y !== null);
  return {
    dots: [...dots.values()].sort((a, b) => weight(b) - weight(a)),
    journeys: [...journeys.values()].sort(byYear),
    firstYear: years.length ? years.reduce((a, b) => Math.min(a, b)) : null,
    lastYear: years.length ? years.reduce((a, b) => Math.max(a, b)) : null,
    placed,
    unplaced: [...unplaced],
  };
}

const weight = (dot: PlaceDot) => dot.births.length + dot.deaths.length;

const countryName = (place: string) => foldPlace(place.split(',').pop() ?? '');

/** "Duxbury, Massachusetts" from a longer place name. */
export function shortPlace(place: string): string {
  const parts = place.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length <= 2) return parts.join(', ');
  const last = parts[parts.length - 1];
  return /^(usa|u\.?s\.?a?\.?|united states( of america)?)$/i.test(last) ? `${parts[0]}, ${parts[parts.length - 2]}` : `${parts[0]}, ${last}`;
}
