import type { Person, Relationship } from '@/lib/types';
import type { Pedigree } from '@/lib/types/genealogy';

export interface ParentLink {
  id: string;
  pedigree: Pedigree;
}

/** Fast lookups over a tree's people and relationships, built once per data change. */
export interface FamilyIndex {
  byId: Map<string, Person>;
  parents: Map<string, ParentLink[]>;
  children: Map<string, string[]>;
  spouses: Map<string, string[]>;
  spouseRel: Map<string, Relationship>;
}

export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function buildFamilyIndex(persons: Person[], relationships: Relationship[]): FamilyIndex {
  const byId = new Map(persons.map((p) => [p.id, p]));
  const parents = new Map<string, ParentLink[]>();
  const children = new Map<string, string[]>();
  const spouses = new Map<string, string[]>();
  const spouseRel = new Map<string, Relationship>();

  const push = <T,>(map: Map<string, T[]>, key: string, value: T, same: (a: T) => boolean) => {
    const list = map.get(key);
    if (!list) map.set(key, [value]);
    else if (!list.some(same)) list.push(value);
  };

  for (const rel of relationships) {
    const a = rel.person1Id;
    const b = rel.person2Id;
    if (!byId.has(a) || !byId.has(b) || a === b) continue;
    if (rel.type === 'parent-child') {
      push(parents, b, { id: a, pedigree: rel.pedigree ?? 'birth' }, (p) => p.id === a);
      push(children, a, b, (c) => c === b);
    } else {
      push(spouses, a, b, (s) => s === b);
      push(spouses, b, a, (s) => s === a);
      if (!spouseRel.has(pairKey(a, b))) spouseRel.set(pairKey(a, b), rel);
    }
  }

  const birthYear = (id: string) => byId.get(id)?.birthDate?.toDate().getFullYear() ?? Infinity;
  for (const list of children.values()) list.sort((x, y) => birthYear(x) - birthYear(y));

  return { byId, parents, children, spouses, spouseRel };
}

/** Father and mother for chart purposes: birth parents first, then others; male in the father slot. */
export function chartParents(index: FamilyIndex, id: string): [string | null, string | null] {
  const links = [...(index.parents.get(id) ?? [])].sort(
    (a, b) => Number(a.pedigree !== 'birth') - Number(b.pedigree !== 'birth')
  );
  let father: string | null = null;
  let mother: string | null = null;
  for (const link of links) {
    const gender = index.byId.get(link.id)?.gender;
    if (gender === 'female') {
      if (!mother) mother = link.id;
    } else if (gender === 'male') {
      if (!father) father = link.id;
    } else if (!father) father = link.id;
    else if (!mother) mother = link.id;
  }
  return [father, mother];
}

/** Siblings (shared parent), excluding the person. */
export function siblingsOf(index: FamilyIndex, id: string): string[] {
  const result = new Set<string>();
  for (const parent of index.parents.get(id) ?? []) {
    for (const child of index.children.get(parent.id) ?? []) {
      if (child !== id) result.add(child);
    }
  }
  return [...result];
}

/** Children of a person with a specific partner (null = children with no co-parent). */
export function childrenWith(index: FamilyIndex, id: string, partner: string | null): string[] {
  return (index.children.get(id) ?? []).filter((child) => {
    const others = (index.parents.get(child) ?? []).map((p) => p.id).filter((p) => p !== id);
    return partner ? others.includes(partner) : others.length === 0;
  });
}

/** The closest `maxNodes` people to `rootId` (breadth-first over all family links). */
export function neighborhood(index: FamilyIndex, rootId: string, maxNodes: number): Set<string> {
  const seen = new Set<string>();
  if (!index.byId.has(rootId)) return seen;
  seen.add(rootId);
  const queue = [rootId];
  for (let i = 0; i < queue.length && seen.size < maxNodes; i++) {
    const id = queue[i];
    const next = [
      ...(index.spouses.get(id) ?? []),
      ...(index.parents.get(id) ?? []).map((p) => p.id),
      ...(index.children.get(id) ?? []),
    ];
    for (const n of next) {
      if (seen.size >= maxNodes) break;
      if (!seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return seen;
}
