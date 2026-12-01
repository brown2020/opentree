import type { Person } from '@/lib/types';
import type { FamilyIndex } from './familyIndex';

/** How a step's person relates to the previous person on the path. */
export type PathEdge = 'parent' | 'child' | 'spouse';

export interface PathStep {
  personId: string;
  /** Null for the first person. "parent" means this person is a parent of the previous one. */
  edge: PathEdge | null;
}

/** Up-links from `id` to every blood or adoptive ancestor, with the child each was reached from. */
function ancestorsWithPrev(index: FamilyIndex, id: string): Map<string, { dist: number; prev: string | null }> {
  const seen = new Map<string, { dist: number; prev: string | null }>([[id, { dist: 0, prev: null }]]);
  const queue = [id];
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    const d = seen.get(current)!.dist;
    for (const parent of index.parents.get(current) ?? []) {
      if (parent.pedigree === 'step' || seen.has(parent.id)) continue;
      seen.set(parent.id, { dist: d + 1, prev: current });
      queue.push(parent.id);
    }
  }
  return seen;
}

/** From `ancestor` back down to the person the map was built from. */
function chainDown(map: Map<string, { prev: string | null }>, ancestor: string): string[] {
  const chain: string[] = [];
  let cursor: string | null = ancestor;
  while (cursor) {
    chain.push(cursor);
    cursor = map.get(cursor)?.prev ?? null;
  }
  return chain;
}

/** Shortest chain over any family link (parent, child, spouse), for relatives by marriage. */
function anyPath(index: FamilyIndex, from: string, to: string): PathStep[] | null {
  const prev = new Map<string, { id: string | null; edge: PathEdge | null }>([[from, { id: null, edge: null }]]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    if (id === to) break;
    const next: [string, PathEdge][] = [
      ...(index.parents.get(id) ?? []).map((p): [string, PathEdge] => [p.id, 'parent']),
      ...(index.children.get(id) ?? []).map((c): [string, PathEdge] => [c, 'child']),
      ...(index.spouses.get(id) ?? []).map((s): [string, PathEdge] => [s, 'spouse']),
    ];
    for (const [n, edge] of next) {
      if (prev.has(n)) continue;
      prev.set(n, { id, edge });
      queue.push(n);
    }
  }
  if (!prev.has(to)) return null;
  const steps: PathStep[] = [];
  let cursor: string | null = to;
  while (cursor) {
    const p: { id: string | null; edge: PathEdge | null } = prev.get(cursor)!;
    steps.push({ personId: cursor, edge: p.edge });
    cursor = p.id;
  }
  return steps.reverse();
}

/**
 * The chain of people linking `fromId` to `toId`. Blood relatives are
 * joined through their closest common ancestor (up from one, down to the
 * other), matching the label from `describeRelationship`; anyone else is
 * joined by the shortest chain of family links. Null when unconnected.
 */
export function findRelationshipPath(index: FamilyIndex, fromId: string, toId: string): PathStep[] | null {
  if (!index.byId.has(fromId) || !index.byId.has(toId)) return null;
  if (fromId === toId) return [{ personId: fromId, edge: null }];

  const up = ancestorsWithPrev(index, fromId);
  const upB = ancestorsWithPrev(index, toId);
  let anchor: string | null = null;
  let best = Infinity;
  for (const [id, { dist }] of up) {
    const other = upB.get(id);
    if (!other) continue;
    const total = dist + other.dist;
    if (total < best || (total === best && anchor !== null && dist < up.get(anchor)!.dist)) {
      best = total;
      anchor = id;
    }
  }
  if (anchor === null) return anyPath(index, fromId, toId);

  const ascending = chainDown(up, anchor).reverse();
  const descending = chainDown(upB, anchor);
  const steps: PathStep[] = ascending.map((personId, i) => ({ personId, edge: i === 0 ? null : 'parent' }));
  for (const personId of descending.slice(1)) steps.push({ personId, edge: 'child' });
  return steps;
}

const word = (p: Person | undefined, male: string, female: string, neutral: string) =>
  p?.gender === 'male' ? male : p?.gender === 'female' ? female : neutral;

/** The role word for a step ("father", "daughter", "wife"). */
export function edgeWord(edge: PathEdge, person: Person | undefined): string {
  if (edge === 'parent') return word(person, 'father', 'mother', 'parent');
  if (edge === 'child') return word(person, 'son', 'daughter', 'child');
  return word(person, 'husband', 'wife', 'spouse');
}

const fullName = (p: Person | undefined) => (p ? `${p.firstName} ${p.lastName}`.trim() : 'Unknown');

/**
 * Plain-English sentences walking the path, e.g. "Ann Lee's father is Bob
 * Lee." Callers pass privacy-redacted people, so living relatives appear as
 * "Living Surname".
 */
export function explainPath(steps: PathStep[], byId: Map<string, Person>): string[] {
  const sentences: string[] = [];
  for (let i = 1; i < steps.length; i++) {
    const prev = byId.get(steps[i - 1].personId);
    const current = byId.get(steps[i].personId);
    const role = edgeWord(steps[i].edge!, current);
    sentences.push(`${fullName(prev)}’s ${role} is ${fullName(current)}.`);
  }
  return sentences;
}
