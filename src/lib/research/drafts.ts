import type { Gender, Person } from '@/lib/types';
import type { PersonCitation, PersonFact, PreservedTag } from '@/lib/types/genealogy';
import { gedcomDateStringYear, gedcomYearRange } from '@/lib/gedcom/date';
import { isTreatedAsLiving } from '@/lib/utils/personPrivacy';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import type { ArchiveRecord, ExternalEvent, ExternalId, ExternalPerson, ExternalPlace, RecordPerson, ResearchSourceId } from './types';
import type { CandidatePerson, KnownPerson } from './match';

/** Citation and source details of each research source. */
export const SOURCES: Partial<Record<ResearchSourceId, { sourceId: string; title: string; short: string; author: string; publication: string }>> = {
  wikidata: { sourceId: 'research-wikidata', title: 'Wikidata', short: 'Wikidata', author: 'Wikidata contributors', publication: 'https://www.wikidata.org (CC0)' },
  wikipedia: { sourceId: 'research-wikipedia', title: 'Wikipedia', short: 'Wikipedia', author: 'Wikipedia contributors', publication: 'https://en.wikipedia.org (CC BY-SA 4.0)' },
  commons: { sourceId: 'research-commons', title: 'Wikimedia Commons', short: 'Wikimedia Commons', author: 'Wikimedia Commons contributors', publication: 'https://commons.wikimedia.org' },
  openarchives: { sourceId: 'research-openarchives', title: 'Open Archives, civil and church registers', short: 'Open Archives', author: 'Dutch and Belgian archives', publication: 'https://www.openarchieven.nl' },
  familysearch: { sourceId: 'research-familysearch', title: 'FamilySearch Family Tree', short: 'FamilySearch', author: 'FamilySearch contributors', publication: 'https://www.familysearch.org' },
};

export const sourceName = (id: ResearchSourceId) => SOURCES[id]?.short ?? id;

/** People born within this many years, with no recorded death, may be living (FamilySearch's rule, stricter than the app's 100). */
const POSSIBLY_LIVING_YEARS = 110;

/**
 * Whether an external person could be alive. `bornBefore` is a year they must
 * have been born before, e.g. from a child's birth. Without any evidence the
 * answer is yes, so nobody is published by accident.
 */
export function mayBeLiving(person: Pick<ExternalPerson, 'hasDeath' | 'birth'>, bornBefore: number | null, now = new Date()): boolean {
  if (person.hasDeath) return false;
  const born = person.birth?.year ?? bornBefore;
  return born === null || born > now.getFullYear() - POSSIBLY_LIVING_YEARS;
}

/** A person ready to be written to the tree. */
export interface PersonDraft {
  id: string;
  ext: ExternalId;
  firstName: string;
  lastName: string;
  maidenName?: string;
  gender: Gender;
  /** Only a family adds living people; research never does. */
  living?: boolean;
  birthDateText?: string;
  birthPlace?: string;
  deathDateText?: string;
  deathPlace?: string;
  bio?: string;
  places: string[];
  altNames: string[];
  facts: PersonFact[];
  citations: PersonCitation[];
  extra: PreservedTag[];
  notes?: string[];
}

/** Stable document id, so the same external person can only ever be added once. */
export const personDocId = (ext: ExternalId) => `r-${ext.replace(/[^A-Za-z0-9-]/g, '-')}`.slice(0, 120);

const clip = (value: string | undefined, max: number) => (value ? value.slice(0, max).trim() || undefined : undefined);

export function coordinate(value: number | undefined, positive: string, negative: string): string | undefined {
  return value === undefined ? undefined : `${value < 0 ? negative : positive}${Math.abs(value)}`;
}

export function externalCitation(person: Pick<ExternalPerson, 'source' | 'url' | 'fullName'>, basis?: string): PersonCitation {
  const source = SOURCES[person.source];
  return {
    sourceId: source?.sourceId,
    sourceTitle: source?.title ?? person.source,
    page: `Entry for ${person.fullName}${basis ? `, citing ${basis}` : ''}`.slice(0, 300),
    url: person.url,
    // Compiled sources without a reference are rated questionable (QUAY 1).
    ...(basis ? {} : { quality: '1' }),
  };
}

const TYPE_URI: Partial<Record<ResearchSourceId, string>> = {
  wikidata: 'https://www.wikidata.org',
  familysearch: 'https://www.familysearch.org/ark:/61903/4:1',
  openarchives: 'https://www.openarchieven.nl',
};

/** GEDCOM 7 external identifier, kept with the person and in exports. */
export function externalIdTag(source: ResearchSourceId, ext: ExternalId): PreservedTag {
  return { t: 'EXID', v: ext.slice(ext.indexOf(':') + 1), c: [{ t: 'TYPE', v: TYPE_URI[source] ?? source }] };
}

function eventFact(id: string, tag: 'BIRT' | 'DEAT', event: ExternalEvent | undefined, person: ExternalPerson): PersonFact | null {
  if (!event) return null;
  return {
    id, tag,
    date: event.date,
    place: clip(event.place?.name, 200),
    latitude: coordinate(event.place?.lat, 'N', 'S'),
    longitude: coordinate(event.place?.lon, 'E', 'W'),
    citations: [externalCitation(person, event.basis)],
  };
}

export function externalDraft(person: ExternalPerson, id = personDocId(person.id)): PersonDraft {
  const prefix = personDocId(person.id);
  const facts = [
    eventFact(`${prefix}-birt`, 'BIRT', person.birth, person),
    eventFact(`${prefix}-deat`, 'DEAT', person.death ?? (person.hasDeath ? {} : undefined), person),
    ...person.facts.map((f, i): PersonFact => ({
      id: `${prefix}-${i}`,
      tag: f.tag,
      type: f.type,
      value: clip(f.value, 500),
      date: f.date,
      place: clip(f.place?.name, 200),
      latitude: coordinate(f.place?.lat, 'N', 'S'),
      longitude: coordinate(f.place?.lon, 'E', 'W'),
      citations: [externalCitation(person)],
    })),
  ].filter((f): f is PersonFact => f !== null);
  const places = [...new Set(facts.map((f) => f.place).filter((p): p is string => Boolean(p)))].slice(0, 50);
  return {
    id, ext: person.id,
    firstName: clip(person.given, 100) ?? 'Unknown',
    lastName: clip(person.surname, 100) ?? 'Unknown',
    gender: person.gender,
    birthDateText: clip(person.birth?.date, 100),
    birthPlace: clip(person.birth?.place?.name, 200),
    deathDateText: clip(person.death?.date, 100),
    deathPlace: clip(person.death?.place?.name, 200),
    places,
    altNames: person.altNames.map((n) => n.slice(0, 100)).filter(Boolean).slice(0, 20),
    facts,
    citations: [externalCitation(person)],
    extra: [externalIdTag(person.source, person.id)],
  };
}

export function recordCitation(record: ArchiveRecord): PersonCitation {
  return {
    sourceId: SOURCES.openarchives?.sourceId,
    sourceTitle: `${record.archive}, ${record.kind} register`,
    page: record.reference.slice(0, 300),
    date: record.date,
    url: record.url,
    ...(record.scanUrl ? { notes: [`Scan of the original: ${record.scanUrl}`] } : {}),
  };
}

const RESIDUAL = /^(n\.?n\.?|onbekend|unknown|niet vermeld|nvt|-+)$/i;
export const isNamed = (p: RecordPerson | undefined): p is RecordPerson =>
  Boolean(p && p.given && p.surname && !RESIDUAL.test(p.given) && !RESIDUAL.test(p.surname));

export const recordExt = (record: ArchiveRecord, role: RecordPerson['role']): ExternalId => `oa:${record.id}:${role}`;

export function recordDraft(record: ArchiveRecord, person: RecordPerson): PersonDraft {
  const ext = recordExt(record, person.role);
  const prefix = personDocId(ext);
  const citation = recordCitation(record);
  const facts: PersonFact[] = [];
  if (person.birthDate || person.birthPlace) facts.push({ id: `${prefix}-birt`, tag: 'BIRT', date: person.birthDate, place: clip(person.birthPlace, 200), citations: [citation] });
  if (person.occupation) facts.push({ id: `${prefix}-occu`, tag: 'OCCU', value: person.occupation, date: record.date, place: clip(record.place, 200), citations: [citation] });
  return {
    id: personDocId(ext), ext,
    firstName: clip(person.given, 100) ?? 'Unknown',
    lastName: clip(person.surname, 100) ?? 'Unknown',
    gender: person.gender,
    birthDateText: person.birthDate,
    birthPlace: clip(person.birthPlace, 200),
    places: [...new Set(facts.map((f) => f.place).filter((p): p is string => Boolean(p)))],
    altNames: [],
    facts,
    citations: [citation],
    extra: [externalIdTag('openarchives', ext)],
  };
}

export const yearOf = (date: { toDate(): Date } | null | undefined, text?: string | null): number | null =>
  gedcomDateStringYear(text) ?? date?.toDate().getFullYear() ?? null;

/** Like `yearOf`, but nothing for a date that only sets a limit ("BEF 1780"), so it is not compared as if it were the year. */
export const comparableYear = (date: { toDate(): Date } | null | undefined, text?: string | null): number | null => {
  const range = gedcomYearRange(text);
  return (range.from === null) !== (range.to === null) ? null : yearOf(date, text);
};

export const personName = (p: Pick<Person, 'firstName' | 'lastName'>) =>
  [p.firstName, p.lastName].filter((v) => v && v !== 'Unknown').join(' ') || 'Unknown person';

export const lifeSpan = (birth: number | null | undefined, death: number | null | undefined) =>
  birth || death ? `${birth ?? '?'}–${death ?? '?'}` : '';

/** What matching may know about a tree person. Living relatives are used only in the browser. */
export function knownPerson(person: Person, index: FamilyIndex): KnownPerson {
  const relatives = [
    ...(index.parents.get(person.id) ?? []).map((p) => p.id),
    ...(index.spouses.get(person.id) ?? []),
    ...(index.children.get(person.id) ?? []),
  ].map((id) => index.byId.get(id)).filter((p): p is Person => Boolean(p));
  return {
    given: [person.firstName, person.middleName].filter(Boolean).join(' '),
    surname: person.lastName === 'Unknown' ? '' : person.lastName,
    otherSurnames: [person.maidenName, ...(person.altNames ?? []).map((n) => n.trim().split(/\s+/).pop())].filter((n): n is string => Boolean(n)),
    gender: person.gender,
    birthYear: comparableYear(person.birthDate, person.birthDateText),
    deathYear: comparableYear(person.deathDate, person.deathDateText),
    birthPlace: person.birthPlace,
    deathPlace: person.deathPlace,
    relatives: relatives.map(personName),
  };
}

export function externalCandidate(person: ExternalPerson): CandidatePerson {
  return {
    given: person.given,
    surname: person.surname,
    altNames: person.altNames,
    gender: person.gender,
    birthYear: person.birth?.year ?? null,
    deathYear: person.death?.year ?? null,
    birthPlace: person.birth?.place?.name,
    deathPlace: person.death?.place?.name,
    relatives: [...person.parents, ...person.spouses, ...person.children].map((l) => l.name).filter((n): n is string => Boolean(n)),
  };
}

/** Research may look up this person: known to be dead or born long enough ago, and named. */
export function isSearchable(person: Person, now = new Date()): boolean {
  return !isTreatedAsLiving(person, now) && Boolean(person.firstName) && person.firstName !== 'Unknown' && Boolean(person.lastName) && person.lastName !== 'Unknown';
}

export function collectGeo(people: (ExternalPerson | null | undefined)[]): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  const put = (place: ExternalPlace | undefined) => {
    if (place?.lat !== undefined && place.lon !== undefined) out[place.name.slice(0, 200)] = [place.lat, place.lon];
  };
  for (const p of people) {
    put(p?.birth?.place);
    put(p?.death?.place);
    for (const f of p?.facts ?? []) put(f.place);
  }
  return out;
}
