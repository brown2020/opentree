import { Timestamp } from 'firebase/firestore';
import type { Pedigree, PersonCitation, PersonFact } from './genealogy';

export type RelationshipType = 'parent-child' | 'spouse';

export interface Relationship {
  id: string;
  type: RelationshipType;
  person1Id: string; // parent for parent-child, either spouse for spouse
  person2Id: string; // child for parent-child, either spouse for spouse
  marriageDate: Timestamp | null;
  divorceDate: Timestamp | null;
  /** Parent-child only: how the child is linked. Absent means birth. */
  pedigree?: Pedigree;
  /** Spouse only: details imported from a GEDCOM family record. */
  marriageDateText?: string | null;
  marriagePlace?: string | null;
  divorceDateText?: string | null;
  facts?: PersonFact[];
  notes?: string[];
  citations?: PersonCitation[];
  gedcomFamilyId?: string;
  createdAt: Timestamp;
}
