import type { Pedigree, PreservedTag } from '@/lib/gedcom/types';

export type { Pedigree, PreservedTag };

/** A citation of a tree-level source, attached to a person, fact, or family. */
export interface PersonCitation {
  sourceId?: string;
  sourceTitle?: string;
  page?: string;
  text?: string;
  date?: string;
  quality?: string;
  apid?: string;
  url?: string;
  notes?: string[];
  extra?: PreservedTag[];
}

/** A link to a media file. The file itself may not be stored in OpenTree. */
export interface PersonMediaLink {
  file?: string;
  title?: string;
  form?: string;
  primary?: boolean;
  gedcomId?: string;
  type?: string;
  date?: string;
  place?: string;
  description?: string;
  /** Story text (Ancestry stories), HTML removed. */
  text?: string;
  ancestryId?: string;
}

export interface PersonName {
  full: string;
  given: string;
  surname: string;
  prefix?: string;
  suffix?: string;
  nickname?: string;
  type?: string;
  citations?: PersonCitation[];
}

/** A dated fact or event. `date` keeps the original GEDCOM date text (e.g. "ABT 1850"). */
export interface PersonFact {
  id: string;
  tag: string;
  type?: string;
  value?: string;
  date?: string;
  sortKey?: number;
  place?: string;
  latitude?: string;
  longitude?: string;
  address?: string;
  age?: string;
  cause?: string;
  agency?: string;
  notes?: string[];
  citations?: PersonCitation[];
  media?: PersonMediaLink[];
  extra?: PreservedTag[];
}

/**
 * Full genealogical detail for one person, stored in
 * trees/{treeId}/persons/{personId}/restricted/genealogy and read only on
 * the person page and during export.
 */
export interface PersonGenealogy {
  gedcomId?: string;
  names: PersonName[];
  facts: PersonFact[];
  notes: string[];
  citations: PersonCitation[];
  media: PersonMediaLink[];
  tags: string[];
  extra: PreservedTag[];
}

/** A tree-level source record (GEDCOM SOUR), shared by many citations. */
export interface TreeSource {
  id: string;
  title: string;
  author?: string;
  publication?: string;
  abbreviation?: string;
  repository?: string;
  callNumber?: string;
  text?: string;
  notes?: string[];
  apid?: string;
  gedcomId?: string;
  media?: PersonMediaLink[];
  extra?: PreservedTag[];
}

export const EMPTY_GENEALOGY: PersonGenealogy = {
  names: [],
  facts: [],
  notes: [],
  citations: [],
  media: [],
  tags: [],
  extra: [],
};
