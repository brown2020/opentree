/** Compact serialized GEDCOM subtree, used to preserve tags OpenTree does not model. */
export interface PreservedTag {
  t: string;
  v?: string;
  c?: PreservedTag[];
}

export interface GedcomCitation {
  sourceXref?: string;
  /** Inline (pointer-less) source text, or the resolved source title. */
  title?: string;
  page?: string;
  text?: string;
  date?: string;
  quality?: string;
  notes?: string[];
  /** Ancestry record pointer (_APID), e.g. "1,7602::123456789". */
  apid?: string;
  /** Web address from DATA.WWW / WWW (e.g. a newspapers.com clipping). */
  url?: string;
  media?: GedcomMediaRef[];
  extra?: PreservedTag[];
}

export interface GedcomMediaRef {
  xref?: string;
  file?: string;
  form?: string;
  title?: string;
  primary?: boolean;
  /** "image", "story", "link", "document"… from FILE.FORM.TYPE / _MTYPE. */
  type?: string;
  date?: string;
  place?: string;
  /** Description or source URL (Ancestry _DSCR). */
  description?: string;
  /** Plain text of an Ancestry story (_META), HTML removed. */
  text?: string;
  /** Ancestry media id (_OID); Ancestry exports no file paths or URLs for media. */
  ancestryId?: string;
}

export interface GedcomName {
  full: string;
  given: string;
  surname: string;
  prefix?: string;
  suffix?: string;
  nickname?: string;
  /** NAME.TYPE, e.g. "birth", "aka", "married". */
  type?: string;
  citations?: GedcomCitation[];
}

export interface GedcomFact {
  tag: string;
  /** TYPE descriptor (required for EVEN/FACT, optional elsewhere). */
  type?: string;
  value?: string;
  date?: string;
  place?: string;
  latitude?: string;
  longitude?: string;
  address?: string;
  age?: string;
  cause?: string;
  agency?: string;
  notes?: string[];
  citations?: GedcomCitation[];
  media?: GedcomMediaRef[];
  extra?: PreservedTag[];
}

export type Pedigree = 'birth' | 'adopted' | 'step' | 'foster' | 'sealing' | 'guardian' | 'unknown';

export interface GedcomChildLink {
  familyXref: string;
  pedigree?: Pedigree;
}

export interface GedcomIndividual {
  xref: string;
  names: GedcomName[];
  sex: 'M' | 'F' | 'U';
  facts: GedcomFact[];
  famc: GedcomChildLink[];
  fams: string[];
  notes: string[];
  citations: GedcomCitation[];
  media: GedcomMediaRef[];
  /** Ancestry _MTTAG tag names. */
  tags: string[];
  extra: PreservedTag[];
}

export interface GedcomFamilyChild {
  xref: string;
  /** Relationship to father / mother from Ancestry _FREL / _MREL or PEDI. */
  fatherPedigree?: Pedigree;
  motherPedigree?: Pedigree;
}

export interface GedcomFamily {
  xref: string;
  husband?: string;
  wife?: string;
  children: GedcomFamilyChild[];
  facts: GedcomFact[];
  notes: string[];
  citations: GedcomCitation[];
  media: GedcomMediaRef[];
  extra: PreservedTag[];
}

export interface GedcomSource {
  xref: string;
  title: string;
  author?: string;
  publication?: string;
  abbreviation?: string;
  text?: string;
  repository?: string;
  callNumber?: string;
  notes: string[];
  apid?: string;
  media: GedcomMediaRef[];
  extra: PreservedTag[];
}

export interface GedcomMediaObject {
  xref: string;
  files: { file: string; form?: string; title?: string; type?: string }[];
  title?: string;
  notes: string[];
  date?: string;
  place?: string;
  description?: string;
  text?: string;
  ancestryId?: string;
}

export interface GedcomHeader {
  sourceSystem?: string;
  sourceName?: string;
  sourceVersion?: string;
  treeName?: string;
  gedcomVersion?: string;
  charset?: string;
  date?: string;
  fileName?: string;
}

export interface GedcomStats {
  lines: number;
  individuals: number;
  families: number;
  sources: number;
  notes: number;
  media: number;
  repositories: number;
  citations: number;
  facts: number;
}

export interface GedcomDocument {
  header: GedcomHeader;
  individuals: GedcomIndividual[];
  families: GedcomFamily[];
  sources: GedcomSource[];
  media: GedcomMediaObject[];
  warnings: string[];
  stats: GedcomStats;
  /** Underscore (vendor) tags seen anywhere in the file, with counts. */
  customTags: Record<string, number>;
  /** Tags OpenTree neither modeled nor preserved, by path (e.g. "OBJE._CLON"), with counts. */
  droppedTags: Record<string, number>;
  /** Level-0 record types that were skipped (e.g. SUBM, _MTTAG). */
  skippedRecords: Record<string, number>;
}
