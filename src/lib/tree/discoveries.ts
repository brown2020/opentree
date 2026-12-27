import type { FamousDescendant } from '@/lib/research/types';
import type { Person, Relationship } from '@/lib/types';
import type { FamilyIndex } from './familyIndex';
import { PASSENGERS, type Passenger, type Ship } from './passengers';
import { bloodLabel, describeRelationship } from '@/lib/utils/relationshipCalculator';
import { birthYearOf, deathYearOf } from './search';

/** Where each direct ancestor by birth stands: generations up, and the child the line runs through. */
export type DirectLine = Map<string, { gen: number; childId: string | null }>;

export function directLine(index: FamilyIndex, homeId: string): DirectLine {
  const line: DirectLine = new Map(index.byId.has(homeId) ? [[homeId, { gen: 0, childId: null }]] : []);
  for (const [id, { gen }] of line) {
    for (const parent of index.parents.get(id) ?? []) {
      // Map iteration also visits what is added here, nearest generation first.
      if (parent.pedigree === 'birth' && !line.has(parent.id)) line.set(parent.id, { gen: gen + 1, childId: id });
    }
  }
  return line;
}

/** Everyone from an ancestor down to the home person. */
export function descentFrom(line: DirectLine, ancestorId: string): string[] {
  const path: string[] = [];
  for (let id: string | null = ancestorId; id; id = line.get(id)?.childId ?? null) path.push(id);
  return path;
}

/** Parent-child links in a descent that name a source, as `parent>child`. */
export function sourcedLinks(relationships: Relationship[]): Set<string> {
  return new Set(relationships.filter((r) => r.type === 'parent-child' && r.citations?.length).map((r) => `${r.person1Id}>${r.person2Id}`));
}

/** Wikidata items of a tree person: linked by research, or part of the id research gave them. */
export function itemsOf(personId: string, links?: Map<string, Set<string>>): string[] {
  const items = [...(links?.get(personId) ?? [])].filter((ext) => ext.startsWith('wd:')).map((ext) => ext.slice(3));
  const own = /^r-wd-(Q\d+)$/i.exec(personId)?.[1];
  return own && !items.includes(own) ? [...items, own] : items;
}

export interface Voyager {
  ship: Ship;
  personId: string;
  /** `source`: identified by an outside source. `name`: name and dates agree. */
  basis: 'source' | 'name';
  /** Relationship to the home person, or null when there is none. */
  relation: string | null;
  direct: boolean;
}

const fold = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const COLONY = /plymouth|massachusetts|duxbury|new england|new hampshire/i;

function matches(p: Person, passenger: Passenger): boolean {
  const given = fold(p.firstName).split(' ')[0];
  const surnames = [p.lastName, p.maidenName ?? ''].map(fold);
  if (!passenger.given.some((g) => fold(g) === given) || !passenger.surnames.some((s) => surnames.includes(fold(s)))) return false;
  const born = birthYearOf(p);
  const died = deathYearOf(p);
  const near = (a: number | null, b: number | null, within: number) => a !== null && b !== null && Math.abs(a - b) <= within;
  if (born !== null && passenger.born !== null && !near(born, passenger.born, 6)) return false;
  if (near(died, passenger.died, 2)) return true;
  // Without a death year, a name and birth year alone fit too many people who stayed in England.
  return died === null && near(born, passenger.born, 3) && COLONY.test([p.birthPlace, p.deathPlace, ...(p.places ?? [])].join(' '));
}

/** Mayflower and Fortune passengers in the tree, direct ancestors first. */
export function findVoyagers(index: FamilyIndex, homeId: string | null, line: DirectLine, links?: Map<string, Set<string>>): Voyager[] {
  const byItem = new Map(PASSENGERS.filter((p) => p.item).map((p) => [p.item, p]));
  const found: Voyager[] = [];
  for (const person of index.byId.values()) {
    const known = itemsOf(person.id, links);
    const passenger = known.map((item) => byItem.get(item)).find(Boolean)
      // Identified as someone else: a shared name means nothing.
      ?? (known.length > 0 ? undefined : PASSENGERS.find((p) => matches(person, p)));
    if (!passenger) continue;
    const relation = homeId && person.id !== homeId ? describeRelationship(person.id, homeId, [], [], index) : null;
    found.push({
      ship: passenger.ship, personId: person.id, basis: known.length > 0 ? 'source' : 'name', direct: line.has(person.id),
      relation: relation && relation.kind !== 'none' ? relation.label : null,
    });
  }
  const depth = (v: Voyager) => line.get(v.personId)?.gen ?? Infinity;
  return found.sort((a, b) => Number(b.direct) - Number(a.direct) || (depth(a) - depth(b) || 0));
}

const EARLIEST_FOUNDER = 1550;

/**
 * The furthest ancestors whose descendants are worth looking up: everyone
 * below them is covered too. Medieval families are left out, since half of
 * Europe descends from them and the lookup never ends.
 */
export function founders(index: FamilyIndex, line: DirectLine, links?: Map<string, Set<string>>): { personId: string; item: string; gen: number }[] {
  const eligible = (id: string) => {
    const person = index.byId.get(id);
    const born = person ? birthYearOf(person) : null;
    return line.has(id) && born !== null && born >= EARLIEST_FOUNDER ? itemsOf(id, links)[0] : undefined;
  };
  return [...line].flatMap(([personId, { gen }]) => {
    const item = eligible(personId);
    const covered = (index.parents.get(personId) ?? []).some((parent) => parent.pedigree === 'birth' && eligible(parent.id));
    return item && !covered ? [{ personId, item, gen }] : [];
  });
}

export interface FamousCousin {
  person: FamousDescendant;
  label: string;
  /** The nearest ancestor both share on this line. */
  sharedId: string;
  /** From the shared ancestor down to the famous person, outside this tree. */
  path: FamousDescendant['path'];
  distance: number;
}

/** How a famous descendant of an ancestor is related to the home person, or null for the direct line itself. */
export function relateFamous(person: FamousDescendant, line: DirectLine, treeIdOf: (item: string) => string | undefined): FamousCousin | null {
  for (let i = person.path.length - 1; i >= 0; i--) {
    const sharedId = treeIdOf(person.path[i].id);
    const at = sharedId ? line.get(sharedId) : undefined;
    if (!sharedId || !at) continue;
    const down = person.path.length - 1 - i;
    if (down === 0 || at.gen === 0) return null;
    return { person, label: bloodLabel(down, at.gen, person.gender, false), sharedId, path: person.path.slice(i), distance: down + at.gen };
  }
  return null;
}

/** One entry per famous person, by the closest connection, best known first. */
export function closestCousins(cousins: FamousCousin[]): FamousCousin[] {
  const best = new Map<string, FamousCousin>();
  for (const c of cousins) {
    const known = best.get(c.person.id);
    if (!known || c.distance < known.distance) best.set(c.person.id, c);
  }
  return [...best.values()].sort((a, b) => b.person.fame - a.person.fame);
}

export interface FamilyRecord { title: string; value: string; personId: string }

/** Superlatives of the direct line. Living people are never singled out. */
export function familyRecords(index: FamilyIndex, line: DirectLine): FamilyRecord[] {
  const people = [...line.keys()].map((id) => index.byId.get(id)!).filter((p) => !p.isLiving);
  const top = (score: (p: Person) => number | null) => {
    let best: { p: Person; n: number } | null = null;
    for (const p of people) {
      const n = score(p);
      if (n !== null && (!best || n > best.n)) best = { p, n };
    }
    return best;
  };
  const records: FamilyRecord[] = [];
  const first = top((p) => { const y = birthYearOf(p); return y === null ? null : -y; });
  if (first) records.push({ title: 'Earliest birth', value: String(-first.n), personId: first.p.id });
  const oldest = top((p) => {
    const [b, d] = [birthYearOf(p), deathYearOf(p)];
    return b !== null && d !== null && d - b >= 60 && d - b <= 110 ? d - b : null;
  });
  if (oldest) records.push({ title: 'Longest life', value: `About ${oldest.n} years`, personId: oldest.p.id });
  const family = top((p) => index.children.get(p.id)?.length ?? null);
  if (family && family.n >= 4) records.push({ title: 'Largest family', value: `${family.n} children`, personId: family.p.id });
  return records;
}

/** Surnames on the direct line of people who have died, most frequent first, for finding family histories. */
export function lineSurnames(index: FamilyIndex, line: DirectLine, max = 6): string[] {
  const counts = new Map<string, number>();
  for (const id of line.keys()) {
    const person = index.byId.get(id)!;
    if (person.isLiving || !person.lastName || /^(unknown|\?+|private|living)$/i.test(person.lastName)) continue;
    counts.set(person.lastName, (counts.get(person.lastName) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, max).map(([name]) => name);
}
