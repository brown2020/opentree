import type { Gender } from '@/lib/types';

/**
 * Shapes shared by the research engine (browser) and the source adapters
 * (server). Every external source is normalized into these before anything
 * reaches a tree.
 */

export type ResearchSourceId =
  | 'wikidata'
  | 'openarchives'
  | 'familysearch'
  | 'wikipedia'
  | 'commons'
  | 'internetarchive'
  | 'wikitree'
  | 'newspapers';

/** Prefixed identifier of a person in an external source, e.g. "wd:Q6218491" or "fs:KWZJ-9XX". */
export type ExternalId = string;

export interface ExternalPlace {
  name: string;
  lat?: number;
  lon?: number;
  /** Country name, used to decide which regional archives are worth searching. */
  country?: string;
}

export interface ExternalEvent {
  /** GEDCOM date text, e.g. "12 SEP 1687" or "ABT 1599". */
  date?: string;
  year?: number;
  place?: ExternalPlace;
  /** What the source itself cites for this statement, if anything. */
  basis?: string;
}

/**
 * How well a source backs a family link: `cited` means it names an
 * independent reference, `stated` means it asserts the link without one,
 * `disputed` means it marks the link as presumed, disputed, or one of several.
 */
export type LinkStrength = 'cited' | 'stated' | 'disputed';

export type LinkRole = 'father' | 'mother' | 'spouse' | 'child';

export interface ExternalLink {
  id: ExternalId;
  role: LinkRole;
  strength: LinkStrength;
  name?: string;
  /** Reference named by the source, e.g. "The Peerage". */
  basis?: string;
  marriage?: ExternalEvent;
  /** Adoptive, foster, or step link rather than birth. */
  pedigree?: 'adopted' | 'foster' | 'step';
}

export interface ExternalFact {
  tag: 'OCCU' | 'TITL' | 'BURI' | 'EVEN' | 'RELI' | 'EDUC';
  type?: string;
  value?: string;
  date?: string;
  place?: ExternalPlace;
}

export interface ExternalPerson {
  id: ExternalId;
  source: ResearchSourceId;
  url: string;
  given: string;
  surname: string;
  fullName: string;
  altNames: string[];
  gender: Gender;
  birth?: ExternalEvent;
  death?: ExternalEvent;
  /** The source records a death, even if undated. */
  hasDeath: boolean;
  /** Fictional, legendary, or of disputed existence. */
  legendary?: boolean;
  /** Parents were not part of the answer; ask again before concluding there are none. */
  partial?: boolean;
  parents: ExternalLink[];
  spouses: ExternalLink[];
  children: ExternalLink[];
  facts: ExternalFact[];
  description?: string;
  /** Wikimedia Commons file name of a portrait. */
  image?: string;
  /** English Wikipedia article title. */
  article?: string;
  /** Identifiers in other genealogy sites, for links only. */
  otherIds?: Partial<Record<'wikitree' | 'familysearch' | 'geni' | 'findagrave' | 'peerage', string>>;
}

/** A person named in one archival record. */
export interface RecordPerson {
  role: 'groom' | 'bride' | 'groomFather' | 'groomMother' | 'brideFather' | 'brideMother' | 'child' | 'father' | 'mother' | 'deceased' | 'partner' | 'other';
  given: string;
  surname: string;
  gender: Gender;
  /** Birth year, exact or derived from the age stated in the record. */
  birthDate?: string;
  birthYear?: number;
  birthPlace?: string;
  occupation?: string;
}

/** One indexed historical record, e.g. a civil marriage registration. */
export interface ArchiveRecord {
  /** "archive:identifier" */
  id: string;
  url: string;
  kind: 'marriage' | 'birth' | 'death' | 'other';
  date?: string;
  year?: number;
  place?: string;
  archive: string;
  /** Human-readable citation of the original register. */
  reference: string;
  sourceType: string;
  /** Page where the archive shows a scan of the original. */
  scanUrl?: string;
  people: RecordPerson[];
}

export interface LicensedPhoto {
  file: string;
  /** upload.wikimedia.org image, fetched through the photo proxy. */
  imageUrl: string;
  pageUrl: string;
  author: string;
  license: string;
  licenseUrl?: string;
  width?: number;
  height?: number;
}

export interface Biography {
  title: string;
  text: string;
  url: string;
  license: string;
}

export interface LibraryLead {
  title: string;
  url: string;
  year?: string;
  creator?: string;
  source: 'internetarchive' | 'newspapers';
}

export interface SourceStatus {
  id: ResearchSourceId;
  name: string;
  provides: string;
  url: string;
  /** `ready`: used now. `connect`: configured, needs the user to sign in. `needs-setup`: missing credentials. `unavailable`: did not answer. */
  state: 'ready' | 'connect' | 'needs-setup' | 'unavailable';
  detail?: string;
}

/** A well-known person who has died, descended from someone in the tree. */
export interface FamousDescendant {
  id: string;
  name: string;
  gender: Gender;
  description?: string;
  born?: number;
  died: number;
  /** Number of Wikipedia languages with an article: a rough measure of fame. */
  fame: number;
  image?: string;
  /** From the shared ancestor down to this person, both included. */
  path: { id: string; name: string }[];
}
