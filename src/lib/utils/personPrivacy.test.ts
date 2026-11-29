import { describe, it, expect } from 'vitest';
import {
  canViewFullPerson,
  isTreatedAsLiving,
  personYearLabel,
  redactLivingPerson,
  getPersonForViewer,
  getPersonLifespanLabel,
} from './personPrivacy';
import type { Person, Tree, TreeMember } from '@/lib/types';
import { Timestamp } from 'firebase/firestore';

const publicTree: Pick<Tree, 'isPublic' | 'userId'> = {
  isPublic: true,
  userId: 'owner-1',
};

const privateTree: Pick<Tree, 'isPublic' | 'userId'> = {
  isPublic: false,
  userId: 'owner-1',
};

const livingPerson: Person = {
  id: 'p1',
  firstName: 'Jane',
  lastName: 'Doe',
  middleName: 'M',
  maidenName: 'Smith',
  gender: 'female',
  birthDate: Timestamp.fromDate(new Date(1980, 0, 1)),
  birthPlace: 'Boston',
  deathDate: null,
  deathPlace: null,
  isLiving: true,
  profilePhotoUrl: 'https://example.com/photo.jpg',
  bio: 'Private bio',
  createdAt: Timestamp.now(),
  updatedAt: Timestamp.now(),
};

const deceasedPerson: Person = {
  ...livingPerson,
  id: 'p2',
  isLiving: false,
  deathDate: Timestamp.fromDate(new Date('2020-01-01')),
};

const members: Pick<TreeMember, 'userId' | 'accessLevel'>[] = [
  { userId: 'editor-1', accessLevel: 'editor' },
  { userId: 'viewer-1', accessLevel: 'viewer' },
];

describe('canViewFullPerson', () => {
  it('limits living persons to the owner and editors on private trees too', () => {
    expect(canViewFullPerson(privateTree, livingPerson, 'owner-1', members)).toBe(true);
    expect(canViewFullPerson(privateTree, livingPerson, 'editor-1', members)).toBe(true);
    expect(canViewFullPerson(privateTree, livingPerson, 'viewer-1', members)).toBe(false);
  });

  it('allows owner and editors on public trees', () => {
    expect(canViewFullPerson(publicTree, livingPerson, 'owner-1', members)).toBe(true);
    expect(canViewFullPerson(publicTree, livingPerson, 'editor-1', members)).toBe(true);
  });

  it('redacts living persons for viewers and anonymous users on public trees', () => {
    expect(canViewFullPerson(publicTree, livingPerson, 'viewer-1', members)).toBe(false);
    expect(canViewFullPerson(publicTree, livingPerson, null, members)).toBe(false);
    expect(canViewFullPerson(publicTree, livingPerson, 'stranger-1', members)).toBe(false);
  });

  it('always allows deceased persons on public trees', () => {
    expect(canViewFullPerson(publicTree, deceasedPerson, 'viewer-1', members)).toBe(true);
  });
});

describe('redactLivingPerson', () => {
  it('anonymizes the given name and removes sensitive fields', () => {
    const redacted = redactLivingPerson(livingPerson);
    expect(redacted.firstName).toBe('Living');
    expect(redacted.middleName).toBeNull();
    expect(redacted.lastName).toBe('Doe');
    expect(redacted.isLiving).toBe(true);
    expect(redacted.birthDate).toBeNull();
    expect(redacted.bio).toBeNull();
    expect(redacted.profilePhotoUrl).toBeNull();
  });
});

describe('getPersonForViewer', () => {
  it('returns redacted copy for restricted viewers', () => {
    const result = getPersonForViewer(livingPerson, publicTree, 'viewer-1', members);
    expect(result.bio).toBeNull();
    expect(result.firstName).toBe('Living');
  });
});

describe('getPersonLifespanLabel', () => {
  it('shows Living without dates when redacted', () => {
    expect(getPersonLifespanLabel(livingPerson, false)).toBe('Living');
  });

  it('shows birth year when full access', () => {
    expect(getPersonLifespanLabel(livingPerson, true)).toBe('b. 1980');
  });
});

describe('isTreatedAsLiving', () => {
  const now = new Date(2026, 10, 29);
  const base = { ...livingPerson, isLiving: false, deathDate: null };

  it('treats people born within 100 years with no death date as living', () => {
    expect(isTreatedAsLiving({ ...base, birthDate: Timestamp.fromDate(new Date(1950, 0, 1)) }, now)).toBe(true);
    expect(isTreatedAsLiving({ ...base, birthDate: Timestamp.fromDate(new Date(1900, 0, 1)) }, now)).toBe(false);
  });

  it('respects a death date or imported death text', () => {
    expect(isTreatedAsLiving({ ...base, deathDate: Timestamp.fromDate(new Date(2000, 0, 1)) }, now)).toBe(false);
    expect(isTreatedAsLiving({ ...base, deathDateText: 'ABT 2001' }, now)).toBe(false);
  });

  it('protects a recently born person even when marked deceased without a date', () => {
    expect(canViewFullPerson(publicTree, { ...base, birthDate: Timestamp.fromDate(new Date(1990, 0, 1)) }, 'viewer-1', members)).toBe(false);
  });
});

describe('personYearLabel', () => {
  it('shows approximate qualifiers from imported text', () => {
    const ts = Timestamp.fromDate(new Date(1850, 0, 1));
    expect(personYearLabel(ts, 'ABT 1850')).toBe('abt. 1850');
    expect(personYearLabel(ts, 'BEF 1850')).toBe('bef. 1850');
    expect(personYearLabel(ts, '12 JAN 1850')).toBe('1850');
    expect(personYearLabel(null, null)).toBe('');
  });
});
