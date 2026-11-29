import { Timestamp } from 'firebase/firestore';

export type Gender = 'male' | 'female' | 'other' | 'unknown';

export interface Person {
  id: string;
  firstName: string;
  lastName: string;
  middleName: string | null;
  maidenName: string | null;
  gender: Gender;
  birthDate: Timestamp | null;
  birthPlace: string | null;
  deathDate: Timestamp | null;
  deathPlace: string | null;
  isLiving: boolean;
  profilePhotoUrl: string | null;
  bio: string | null;
  /** Original GEDCOM date text when the date is approximate (e.g. "ABT 1850"). */
  birthDateText?: string | null;
  deathDateText?: string | null;
  /** Distinct places from all facts, for search and the place index. */
  places?: string[];
  /** Alternate names (AKA, married, birth), for search. */
  altNames?: string[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
