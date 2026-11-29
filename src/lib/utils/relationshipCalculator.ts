import type { Person, Relationship } from '@/lib/types';
import { buildFamilyIndex, pairKey, type FamilyIndex } from '@/lib/tree/familyIndex';

export interface RelationshipResult {
  /** How the subject is related to the reference person, e.g. "2nd cousin 1x removed". */
  label: string;
  kind: 'self' | 'blood' | 'marriage' | 'none';
  commonAncestorIds: string[];
}

type Gender = Person['gender'];

function g(gender: Gender, male: string, female: string, neutral: string): string {
  return gender === 'male' ? male : gender === 'female' ? female : neutral;
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function greats(n: number): string {
  if (n <= 0) return '';
  if (n === 1) return 'great-';
  return `${ordinal(n)} great-`;
}

/** Generations up from `id` to every ancestor (blood and adoptive links; not step). */
function ancestorDistances(index: FamilyIndex, id: string): Map<string, number> {
  const dist = new Map<string, number>([[id, 0]]);
  const queue = [id];
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    const d = dist.get(current)!;
    for (const parent of index.parents.get(current) ?? []) {
      if (parent.pedigree === 'step' || dist.has(parent.id)) continue;
      dist.set(parent.id, d + 1);
      queue.push(parent.id);
    }
  }
  return dist;
}

/** Label for subject `a` relative to `b` given generations from each to the common ancestor. */
export function bloodLabel(da: number, db: number, gender: Gender, half: boolean): string {
  const h = half ? 'half-' : '';
  if (da === 0 && db === 0) return 'Same person';
  if (da === 0) {
    if (db === 1) return g(gender, 'Father', 'Mother', 'Parent');
    return `${greats(db - 2)}${g(gender, 'grandfather', 'grandmother', 'grandparent')}`.replace(/^./, (c) => c.toUpperCase());
  }
  if (db === 0) {
    if (da === 1) return g(gender, 'Son', 'Daughter', 'Child');
    return `${greats(da - 2)}${g(gender, 'grandson', 'granddaughter', 'grandchild')}`.replace(/^./, (c) => c.toUpperCase());
  }
  if (da === 1 && db === 1) return `${h}${g(gender, 'brother', 'sister', 'sibling')}`.replace(/^./, (c) => c.toUpperCase());
  if (da === 1) {
    return `${h}${greats(db - 2)}${g(gender, 'uncle', 'aunt', 'parent’s sibling')}`.replace(/^./, (c) => c.toUpperCase());
  }
  if (db === 1) {
    return `${h}${greats(da - 2)}${g(gender, 'nephew', 'niece', 'sibling’s child')}`.replace(/^./, (c) => c.toUpperCase());
  }
  const degree = Math.min(da, db) - 1;
  const removed = Math.abs(da - db);
  return `${half ? 'Half ' : ''}${ordinal(degree)} cousin${removed > 0 ? ` ${removed}x removed` : ''}`;
}

function blood(index: FamilyIndex, a: string, b: string): RelationshipResult | null {
  const up = ancestorDistances(index, a);
  const upB = ancestorDistances(index, b);
  let best = Infinity;
  for (const [id, d] of up) {
    const other = upB.get(id);
    if (other !== undefined && d + other < best) best = d + other;
  }
  if (best === Infinity) return null;

  const closest = [...up.keys()].filter((id) => upB.has(id) && up.get(id)! + upB.get(id)! === best);
  // Prefer the ancestor closest to the subject when several tie (pedigree collapse).
  closest.sort((x, y) => up.get(x)! - up.get(y)!);
  const anchor = closest[0];
  const da = up.get(anchor)!;
  const db = upB.get(anchor)!;
  const atAnchor = closest.filter((id) => up.get(id) === da);
  const isCouple =
    atAnchor.length >= 2 &&
    atAnchor.some((x) => atAnchor.some((y) => x !== y && (index.spouseRel.has(pairKey(x, y)) || sharesChild(index, x, y))));
  const half = da > 0 && db > 0 && !isCouple;
  const subject = index.byId.get(a)!;
  return {
    label: bloodLabel(da, db, subject.gender, half),
    kind: 'blood',
    commonAncestorIds: da > 0 && db > 0 ? atAnchor : [],
  };
}

function sharesChild(index: FamilyIndex, x: string, y: string): boolean {
  const kids = new Set(index.children.get(x) ?? []);
  return (index.children.get(y) ?? []).some((k) => kids.has(k));
}

function lower(label: string): string {
  return label.charAt(0).toLowerCase() + label.slice(1);
}

function byMarriage(index: FamilyIndex, a: string, b: string): RelationshipResult | null {
  const subject = index.byId.get(a)!;
  const gender = subject.gender;
  if ((index.spouses.get(a) ?? []).includes(b)) {
    return { label: g(gender, 'Husband', 'Wife', 'Spouse'), kind: 'marriage', commonAncestorIds: [] };
  }

  // Subject is married to a blood relative of the reference person.
  for (const spouse of index.spouses.get(a) ?? []) {
    const rel = blood(index, spouse, b);
    if (!rel) continue;
    const spouseLabel = lower(rel.label);
    let label: string;
    if (/^(half-)?(brother|sister|sibling)$/.test(spouseLabel)) {
      label = g(gender, 'Brother-in-law', 'Sister-in-law', 'Sibling-in-law');
    } else if (/^(son|daughter|child)$/.test(spouseLabel)) {
      label = g(gender, 'Son-in-law', 'Daughter-in-law', 'Child-in-law');
    } else if (/^(father|mother|parent)$/.test(spouseLabel)) {
      label = g(gender, 'Stepfather', 'Stepmother', 'Step-parent');
    } else if (/uncle|aunt|parent’s sibling/.test(spouseLabel) && !spouseLabel.includes('half')) {
      label = `${spouseLabel.replace(/uncle|aunt|parent’s sibling/, g(gender, 'uncle', 'aunt', 'parent’s sibling'))} by marriage`.replace(/^./, (c) => c.toUpperCase());
    } else {
      label = `Spouse of ${spouseLabel}`.replace(/^./, (c) => c.toUpperCase());
    }
    return { label, kind: 'marriage', commonAncestorIds: rel.commonAncestorIds };
  }

  // Subject is a blood relative of the reference person's spouse.
  for (const spouse of index.spouses.get(b) ?? []) {
    const rel = blood(index, a, spouse);
    if (!rel) continue;
    const l = lower(rel.label);
    let label: string;
    if (/^(father|mother|parent)$/.test(l)) label = g(gender, 'Father-in-law', 'Mother-in-law', 'Parent-in-law');
    else if (/^(brother|sister|sibling)$/.test(l) || /^half-(brother|sister|sibling)$/.test(l)) {
      label = g(gender, 'Brother-in-law', 'Sister-in-law', 'Sibling-in-law');
    } else if (/^(son|daughter|child)$/.test(l)) label = g(gender, 'Stepson', 'Stepdaughter', 'Stepchild');
    else label = `Spouse’s ${l}`;
    return { label, kind: 'marriage', commonAncestorIds: rel.commonAncestorIds };
  }

  return null;
}

function connected(index: FamilyIndex, a: string, b: string): boolean {
  const seen = new Set([a]);
  const queue = [a];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    if (id === b) return true;
    const next = [
      ...(index.parents.get(id) ?? []).map((p) => p.id),
      ...(index.children.get(id) ?? []),
      ...(index.spouses.get(id) ?? []),
    ];
    for (const n of next) {
      if (!seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return false;
}

/** How `subjectId` is related to `referenceId` ("subject is the ___ of reference"). */
export function describeRelationship(
  subjectId: string,
  referenceId: string,
  persons: Person[],
  relationships: Relationship[],
  index: FamilyIndex = buildFamilyIndex(persons, relationships)
): RelationshipResult {
  if (subjectId === referenceId) return { label: 'Same person', kind: 'self', commonAncestorIds: [] };
  if (!index.byId.has(subjectId) || !index.byId.has(referenceId)) {
    return { label: 'Not related', kind: 'none', commonAncestorIds: [] };
  }
  const result = blood(index, subjectId, referenceId) ?? byMarriage(index, subjectId, referenceId);
  if (result) return result;
  if (connected(index, subjectId, referenceId)) {
    return { label: 'Distant relative by marriage', kind: 'marriage', commonAncestorIds: [] };
  }
  return { label: 'Not related', kind: 'none', commonAncestorIds: [] };
}

/** Label only; kept for existing callers. */
export function calculateRelationship(
  person1Id: string,
  person2Id: string,
  persons: Person[],
  relationships: Relationship[]
): string {
  return describeRelationship(person1Id, person2Id, persons, relationships).label;
}
