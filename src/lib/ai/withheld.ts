import type { Person, Relationship } from '@/lib/types';
import type { PersonGenealogy } from '@/lib/types/genealogy';

const FAMILYSEARCH = /research-familysearch|familysearch\.org/i;

/**
 * FamilySearch's terms do not allow its data to be given to an AI model
 * without written permission, so anyone research took from there is left out
 * of everything a model sees.
 */
export function fromFamilySearch(person: Pick<Person, 'id'>, genealogy?: PersonGenealogy): boolean {
  if (person.id.startsWith('r-fs-')) return true;
  if (!genealogy) return false;
  return FAMILYSEARCH.test(JSON.stringify([genealogy.citations, genealogy.facts, genealogy.extra, genealogy.names]));
}

/** Family links without anything FamilySearch said about them. */
export const withoutFamilySearch = (relationships: Relationship[]): Relationship[] =>
  relationships.map((r) => (FAMILYSEARCH.test(JSON.stringify(r))
    ? { id: r.id, type: r.type, person1Id: r.person1Id, person2Id: r.person2Id, marriageDate: null, divorceDate: null, createdAt: r.createdAt, ...(r.pedigree ? { pedigree: r.pedigree } : {}) }
    : r));
