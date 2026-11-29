import type { Person, Tree, TreeMember } from '@/lib/types';
import { LIVING_YEARS } from '@/lib/gedcom/living';
import { parseGedcomDate, type GedcomDate } from '@/lib/gedcom/date';

function timestampToDate(timestamp: { toDate(): Date } | null | undefined): Date | null {
  return timestamp ? timestamp.toDate() : null;
}

type TreePrivacyContext = Pick<Tree, 'isPublic' | 'userId'> | null | undefined;
type LivingFields = Pick<Person, 'isLiving' | 'birthDate' | 'deathDate'> &
  Partial<Pick<Person, 'deathDateText'>>;

/**
 * Whether a person must be protected as living: flagged living, or with no
 * death date and born less than LIVING_YEARS ago.
 */
export function isTreatedAsLiving(person: LivingFields, now: Date = new Date()): boolean {
  if (person.isLiving) return true;
  if (person.deathDate || person.deathDateText) return false;
  const birth = timestampToDate(person.birthDate);
  if (!birth) return false;
  return birth.getFullYear() > now.getFullYear() - LIVING_YEARS;
}

/**
 * Whether the current viewer may see full details for a person.
 * Deceased persons are visible to everyone with access. Living persons are
 * visible in full only to the tree owner and editors; viewers and public
 * guests see an anonymized placeholder.
 */
export function canViewFullPerson(
  tree: TreePrivacyContext,
  person: LivingFields,
  userId: string | null | undefined,
  members: Pick<TreeMember, 'userId' | 'accessLevel'>[] = []
): boolean {
  if (!isTreatedAsLiving(person)) return true;
  if (!userId || !tree) return false;
  if (tree.userId === userId) return true;
  const member = members.find((m) => m.userId === userId);
  return member?.accessLevel === 'editor';
}

/** Anonymize a living person record for limited viewers. */
export function redactLivingPerson(person: Person): Person {
  return {
    ...person,
    firstName: 'Living',
    middleName: null,
    maidenName: null,
    birthDate: null,
    birthPlace: null,
    deathDate: null,
    deathPlace: null,
    bio: null,
    profilePhotoUrl: null,
    birthDateText: null,
    deathDateText: null,
    places: [],
    altNames: [],
    isLiving: true,
  };
}

export function getPersonForViewer(
  person: Person,
  tree: TreePrivacyContext,
  userId: string | null | undefined,
  members: Pick<TreeMember, 'userId' | 'accessLevel'>[] = []
): Person {
  if (canViewFullPerson(tree, person, userId, members)) {
    return person;
  }
  return redactLivingPerson(person);
}

const SHORT_QUALIFIER: Partial<Record<GedcomDate['qualifier'], string>> = {
  about: 'abt.',
  estimated: 'est.',
  calculated: 'calc.',
  before: 'bef.',
  after: 'aft.',
  between: 'c.',
  interpreted: '',
};

/** Year label for a date, honoring imported approximate text ("abt. 1850"). */
export function personYearLabel(
  timestamp: { toDate(): Date } | null | undefined,
  text?: string | null
): string {
  const parsed = text ? parseGedcomDate(text) : null;
  if (parsed && parsed.qualifier !== 'exact') {
    const date = timestampToDate(timestamp);
    const year = date?.getFullYear() ?? parsed.start?.year ?? parsed.end?.year;
    if (year === undefined) return parsed.phrase ?? text ?? '';
    const prefix = SHORT_QUALIFIER[parsed.qualifier];
    return prefix ? `${prefix} ${year}` : String(year);
  }
  const date = timestampToDate(timestamp);
  return date ? String(date.getFullYear()) : '';
}

/** Lifespan string for tree cards, search, and visualization nodes. */
export function getPersonLifespanLabel(
  person: Person,
  canViewFull: boolean
): string {
  const living = isTreatedAsLiving(person);
  if (living && !canViewFull) {
    return 'Living';
  }

  const birth = personYearLabel(person.birthDate, person.birthDateText);
  const death = personYearLabel(person.deathDate, person.deathDateText);

  if (!birth) {
    if (living) return 'Living';
    return death ? `d. ${death}` : '';
  }
  if (living) return `b. ${birth}`;
  if (death) return `${birth} – ${death}`;
  return `b. ${birth}`;
}

export function preparePersonsForViewer(
  persons: Person[],
  tree: TreePrivacyContext,
  userId: string | null | undefined,
  members: Pick<TreeMember, 'userId' | 'accessLevel'>[] = []
): Person[] {
  return persons.map((person) =>
    getPersonForViewer(person, tree, userId, members)
  );
}
