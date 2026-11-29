import type { Person } from '@/lib/types';

export interface SimilarPersonMatch {
  person: Person;
  birthYear: number | null;
}

export interface GedcomDuplicateMatch {
  importName: string;
  importBirthYear: number | null;
  existingPerson: Person;
}

function normalizeNamePart(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizePersonName(firstName: string, lastName: string): string {
  return `${normalizeNamePart(firstName)} ${normalizeNamePart(lastName)}`.trim();
}

export function getBirthYear(date: Date | null | undefined): number | null {
  if (!date) return null;
  const year = date.getFullYear();
  return Number.isNaN(year) ? null : year;
}

function personBirthDate(person: Person): Date | null {
  if (!person.birthDate) return null;
  return person.birthDate.toDate();
}

export function namesAreSimilar(
  firstName: string,
  lastName: string,
  person: Pick<Person, 'firstName' | 'lastName'>
): boolean {
  return (
    normalizePersonName(firstName, lastName) ===
    normalizePersonName(person.firstName, person.lastName)
  );
}

/** True when birth years match, or either side lacks a year (name-only signal). */
export function birthYearsCompatible(
  birthDateA: Date | null | undefined,
  birthDateB: Date | null | undefined
): boolean {
  const yearA = getBirthYear(birthDateA ?? null);
  const yearB = getBirthYear(birthDateB ?? null);
  if (yearA != null && yearB != null) return yearA === yearB;
  return true;
}

export function findSimilarPersons(
  firstName: string,
  lastName: string,
  birthDate: Date | null | undefined,
  persons: Person[],
  excludePersonId?: string
): SimilarPersonMatch[] {
  return persons
    .filter((person) => person.id !== excludePersonId)
    .filter(
      (person) =>
        namesAreSimilar(firstName, lastName, person) &&
        birthYearsCompatible(birthDate ?? null, personBirthDate(person))
    )
    .map((person) => ({
      person,
      birthYear: getBirthYear(personBirthDate(person)),
    }));
}

interface ImportCandidate {
  firstName: string;
  lastName: string;
  birthDate: Date | null;
}

/** Match import records against existing tree persons (deduped by existing person id). */
export function findGedcomImportDuplicates(
  candidates: ImportCandidate[],
  existingPersons: Person[]
): GedcomDuplicateMatch[] {
  if (existingPersons.length === 0) return [];
  const byName = new Map<string, Person[]>();
  for (const person of existingPersons) {
    const key = normalizePersonName(person.firstName, person.lastName);
    byName.set(key, [...(byName.get(key) ?? []), person]);
  }

  const seen = new Set<string>();
  const matches: GedcomDuplicateMatch[] = [];

  for (const candidate of candidates) {
    const sameName = byName.get(normalizePersonName(candidate.firstName, candidate.lastName));
    if (!sameName) continue;
    for (const person of sameName) {
      if (seen.has(person.id)) continue;
      if (!birthYearsCompatible(candidate.birthDate, personBirthDate(person))) continue;
      seen.add(person.id);
      matches.push({
        importName: `${candidate.firstName} ${candidate.lastName}`.trim(),
        importBirthYear: getBirthYear(candidate.birthDate),
        existingPerson: person,
      });
    }
  }

  return matches;
}
