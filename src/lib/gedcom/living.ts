import { dateYear, parseGedcomDate } from './date';
import type { GedcomDocument, GedcomFact, GedcomIndividual } from './types';

/** People with no death evidence born within this many years are treated as living. */
export const LIVING_YEARS = 100;

const DEATH_EVIDENCE_TAGS = new Set(['DEAT', 'BURI', 'CREM', 'PROB', '_FUN', '_DCAUSE']);
const BIRTH_TAGS = ['BIRT', 'CHR', 'BAPM'];

// Conservative gaps used to bound an unknown birth year from relatives' dates.
const MIN_PARENT_AGE = 12;
const MAX_PARENT_AGE = 70;
const MAX_SPOUSE_GAP = 40;

function factYear(fact: GedcomFact): number | null {
  return dateYear(parseGedcomDate(fact.date));
}

export function hasDeathEvidence(indi: GedcomIndividual): boolean {
  return indi.facts.some((f) => DEATH_EVIDENCE_TAGS.has(f.tag));
}

export function knownBirthYear(indi: GedcomIndividual): number | null {
  for (const tag of BIRTH_TAGS) {
    const fact = indi.facts.find((f) => f.tag === tag && f.date);
    const year = fact ? factYear(fact) : null;
    if (year !== null) return year;
  }
  return null;
}

/**
 * Decide who is living for every individual in a document.
 *
 * A person is living when there is no death evidence (death, burial,
 * cremation, probate, funeral) and they were born less than ~100 years ago.
 * When the birth year is unknown, the latest year they could plausibly have
 * been born is bounded from their own dated events, marriages, children,
 * parents and spouses; if even that bound is over 100 years ago they are
 * treated as deceased. With no evidence at all they are treated as living.
 */
export function inferLivingStatus(
  doc: Pick<GedcomDocument, 'individuals' | 'families'>,
  now: Date = new Date()
): Map<string, boolean> {
  const cutoff = now.getFullYear() - LIVING_YEARS;
  const byId = new Map(doc.individuals.map((i) => [i.xref, i]));
  const latestBirth = new Map<string, number>();

  const lower = (id: string, year: number | null) => {
    if (year === null || !Number.isFinite(year)) return;
    const current = latestBirth.get(id);
    if (current === undefined || year < current) latestBirth.set(id, year);
  };

  for (const indi of doc.individuals) {
    const birth = knownBirthYear(indi);
    if (birth !== null) {
      latestBirth.set(indi.xref, birth);
      continue;
    }
    for (const fact of indi.facts) lower(indi.xref, factYear(fact));
  }

  const known = new Set(
    doc.individuals.filter((i) => knownBirthYear(i) !== null).map((i) => i.xref)
  );

  // Every value in latestBirth is an upper bound on the real birth year, so
  // bounds derived from relatives stay valid and can chain across generations.
  for (let pass = 0; pass < 4; pass++) {
    for (const fam of doc.families) {
      const spouses = [fam.husband, fam.wife].filter((id): id is string => !!id && byId.has(id));
      const marriageYear = fam.facts
        .filter((f) => f.tag === 'MARR' || f.tag === 'ENGA')
        .map(factYear)
        .find((y) => y !== null) ?? null;

      for (const spouse of spouses) {
        if (known.has(spouse)) continue;
        if (marriageYear !== null) lower(spouse, marriageYear - MIN_PARENT_AGE);
        for (const c of fam.children) {
          const childBirth = latestBirth.get(c.xref);
          if (childBirth !== undefined) {
            lower(spouse, childBirth - MIN_PARENT_AGE);
          }
        }
        const other = spouses.find((s) => s !== spouse);
        const otherBirth = other ? latestBirth.get(other) : undefined;
        if (otherBirth !== undefined) {
          lower(spouse, otherBirth + MAX_SPOUSE_GAP);
        }
      }

      for (const c of fam.children) {
        if (known.has(c.xref) || !byId.has(c.xref)) continue;
        for (const parent of spouses) {
          const parentBirth = latestBirth.get(parent);
          if (parentBirth !== undefined) lower(c.xref, parentBirth + MAX_PARENT_AGE);
        }
      }
    }
  }

  const result = new Map<string, boolean>();
  for (const indi of doc.individuals) {
    if (hasDeathEvidence(indi)) {
      result.set(indi.xref, false);
      continue;
    }
    const bound = latestBirth.get(indi.xref);
    result.set(indi.xref, bound === undefined || bound > cutoff);
  }
  return result;
}
