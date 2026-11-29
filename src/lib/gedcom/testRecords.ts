import { Timestamp } from 'firebase/firestore';
import type { ImportPlan } from './importPlan';
import type { Person, Relationship } from '@/lib/types';
import type { PersonGenealogy, TreeSource } from '@/lib/types/genealogy';

/**
 * Materialize an import plan as in-memory app records, the way the Firestore
 * committer would store them. Lets tests and tools run export, tree views,
 * search, and the tree checker against GEDCOM data without Firebase.
 */
export function planToRecords(plan: ImportPlan): {
  persons: Person[];
  relationships: Relationship[];
  genealogy: Map<string, PersonGenealogy>;
  sources: TreeSource[];
} {
  const now = Timestamp.fromDate(new Date(2026, 0, 1));
  const ts = (d: Date | null) => (d ? Timestamp.fromDate(d) : null);
  const persons: Person[] = plan.persons.map((p) => ({
    id: p.key,
    firstName: p.firstName,
    lastName: p.lastName,
    middleName: p.middleName,
    maidenName: null,
    gender: p.gender,
    birthDate: ts(p.birthDate),
    birthPlace: p.birthPlace,
    deathDate: ts(p.deathDate),
    deathPlace: p.deathPlace,
    isLiving: p.isLiving,
    profilePhotoUrl: null,
    bio: p.bio,
    birthDateText: p.birthDateText,
    deathDateText: p.deathDateText,
    places: p.places,
    altNames: p.altNames,
    createdAt: now,
    updatedAt: now,
  }));
  const relationships: Relationship[] = plan.relationships.map((r, i) => ({
    id: `R${i + 1}`,
    type: r.type,
    person1Id: r.person1Key,
    person2Id: r.person2Key,
    marriageDate: ts(r.marriageDate),
    divorceDate: ts(r.divorceDate),
    pedigree: r.pedigree,
    marriageDateText: r.marriageDateText ?? null,
    marriagePlace: r.marriagePlace ?? null,
    divorceDateText: r.divorceDateText ?? null,
    facts: r.facts,
    notes: r.notes,
    citations: r.citations,
    gedcomFamilyId: r.gedcomFamilyId,
    createdAt: now,
  }));
  return {
    persons,
    relationships,
    genealogy: new Map(plan.persons.map((p) => [p.key, p.genealogy])),
    sources: plan.sources,
  };
}
