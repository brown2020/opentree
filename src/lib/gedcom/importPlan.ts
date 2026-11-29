import { dateSortKey, gedcomDateToJsDate, parseGedcomDate } from './date';
import { inferLivingStatus } from './living';
import type {
  GedcomCitation,
  GedcomDocument,
  GedcomFact,
  GedcomIndividual,
  GedcomMediaRef,
  GedcomName,
  Pedigree,
} from './types';
import type {
  PersonCitation,
  PersonFact,
  PersonGenealogy,
  PersonMediaLink,
  PersonName,
  TreeSource,
} from '@/lib/types/genealogy';
import type { Gender } from '@/lib/types/person';

/** Field limits enforced by firestore.rules. */
export const LIMITS = {
  name: 100,
  place: 200,
  bio: 2000,
  dateText: 100,
  places: 50,
  altNames: 20,
  /** Keep a genealogy document well under Firestore's 1 MiB cap. */
  genealogyBytes: 700_000,
};

export interface PlannedPerson {
  key: string;
  firstName: string;
  lastName: string;
  middleName: string | null;
  gender: Gender;
  isLiving: boolean;
  birthDate: Date | null;
  birthDateText: string | null;
  birthPlace: string | null;
  deathDate: Date | null;
  deathDateText: string | null;
  deathPlace: string | null;
  bio: string | null;
  places: string[];
  altNames: string[];
  genealogy: PersonGenealogy;
}

export interface PlannedRelationship {
  type: 'parent-child' | 'spouse';
  person1Key: string;
  person2Key: string;
  marriageDate: Date | null;
  divorceDate: Date | null;
  pedigree?: Pedigree;
  marriageDateText?: string;
  marriagePlace?: string;
  divorceDateText?: string;
  facts?: PersonFact[];
  notes?: string[];
  citations?: PersonCitation[];
  gedcomFamilyId?: string;
}

/** A source to create. `id` holds the GEDCOM xref until the committer assigns a real id. */
export type PlannedSource = TreeSource;

export interface ImportStats {
  people: number;
  families: number;
  relationships: number;
  spouseLinks: number;
  parentLinks: number;
  nonBirthParentLinks: number;
  sources: number;
  citations: number;
  facts: number;
  notes: number;
  mediaLinks: number;
  living: number;
  approximateDates: number;
  dateRanges: number;
  unparsedDates: number;
  alternateNames: number;
  preservedCustomTags: number;
}

export interface ImportPlan {
  persons: PlannedPerson[];
  relationships: PlannedRelationship[];
  sources: PlannedSource[];
  stats: ImportStats;
  warnings: string[];
  header: GedcomDocument['header'];
  customTags: Record<string, number>;
}

function clip(value: string | undefined | null, max: number): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

function toGender(sex: GedcomIndividual['sex']): Gender {
  return sex === 'M' ? 'male' : sex === 'F' ? 'female' : 'unknown';
}

function mapCitation(c: GedcomCitation): PersonCitation {
  const out: PersonCitation = {};
  if (c.sourceXref) out.sourceId = c.sourceXref;
  if (c.title) out.sourceTitle = c.title;
  if (c.page) out.page = c.page;
  if (c.text) out.text = c.text;
  if (c.date) out.date = c.date;
  if (c.quality) out.quality = c.quality;
  if (c.apid) out.apid = c.apid;
  if (c.url) out.url = c.url;
  if (c.notes?.length) out.notes = c.notes;
  if (c.extra?.length) out.extra = c.extra;
  return out;
}

function mapMedia(m: GedcomMediaRef): PersonMediaLink {
  const out: PersonMediaLink = {};
  if (m.file) out.file = m.file;
  if (m.title) out.title = m.title;
  if (m.form) out.form = m.form;
  if (m.primary) out.primary = true;
  if (m.xref) out.gedcomId = m.xref;
  if (m.type) out.type = m.type;
  if (m.date) out.date = m.date;
  if (m.place) out.place = m.place;
  if (m.description) out.description = m.description;
  if (m.text) out.text = m.text;
  if (m.ancestryId) out.ancestryId = m.ancestryId;
  return out;
}

function mapName(n: GedcomName): PersonName {
  const out: PersonName = { full: n.full, given: n.given, surname: n.surname };
  if (n.prefix) out.prefix = n.prefix;
  if (n.suffix) out.suffix = n.suffix;
  if (n.nickname) out.nickname = n.nickname;
  if (n.type) out.type = n.type;
  if (n.citations?.length) out.citations = n.citations.map(mapCitation);
  return out;
}

function mapFact(f: GedcomFact, id: string): PersonFact {
  const out: PersonFact = { id, tag: f.tag };
  if (f.type) out.type = f.type;
  if (f.value) out.value = f.value;
  if (f.date) {
    out.date = f.date;
    const key = dateSortKey(parseGedcomDate(f.date));
    if (key !== null) out.sortKey = key;
  }
  if (f.place) out.place = f.place;
  if (f.latitude) out.latitude = f.latitude;
  if (f.longitude) out.longitude = f.longitude;
  if (f.address) out.address = f.address;
  if (f.age) out.age = f.age;
  if (f.cause) out.cause = f.cause;
  if (f.agency) out.agency = f.agency;
  if (f.notes?.length) out.notes = f.notes;
  if (f.citations?.length) out.citations = f.citations.map(mapCitation);
  if (f.media?.length) out.media = f.media.map(mapMedia);
  if (f.extra?.length) out.extra = f.extra;
  return out;
}

function firstFact(indi: GedcomIndividual, tags: string[]): GedcomFact | undefined {
  for (const tag of tags) {
    const withDate = indi.facts.find((f) => f.tag === tag && (f.date || f.place));
    if (withDate) return withDate;
  }
  return undefined;
}

function primaryName(indi: GedcomIndividual): GedcomName | undefined {
  return indi.names.find((n) => !n.type || n.type === 'birth') ?? indi.names[0];
}

function splitGiven(given: string): { first: string; middle: string | null } {
  const parts = given.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: '', middle: null };
  return { first: parts[0], middle: parts.length > 1 ? parts.slice(1).join(' ') : null };
}

function jsonSize(value: unknown): number {
  return JSON.stringify(value).length;
}

/** Shrink an oversized genealogy record by dropping preserved tags, then media links. */
function fitGenealogy(g: PersonGenealogy, warnings: string[], key: string): PersonGenealogy {
  if (jsonSize(g) <= LIMITS.genealogyBytes) return g;
  const slim: PersonGenealogy = {
    ...g,
    extra: [],
    facts: g.facts.map((f) => ({ ...f, extra: undefined })),
  };
  if (jsonSize(slim) <= LIMITS.genealogyBytes) {
    warnings.push(`@${key}@ is very large; vendor-specific tags were dropped to fit.`);
    return slim;
  }
  const noStories = { ...slim, media: slim.media.map((m) => ({ ...m, text: m.text?.slice(0, 2000) })) };
  if (jsonSize(noStories) <= LIMITS.genealogyBytes) {
    warnings.push(`@${key}@ is very large; vendor tags were dropped and long stories shortened to fit.`);
    return noStories;
  }
  const slimmer = { ...slim, media: [], facts: slim.facts.map((f) => ({ ...f, media: undefined })) };
  warnings.push(`@${key}@ is very large; vendor tags and media links were dropped to fit.`);
  return slimmer;
}

/**
 * Turn a parsed GEDCOM document into OpenTree records. Pure: no Firestore,
 * no ids beyond GEDCOM xrefs, so it is fully unit-testable at scale.
 */
export function buildImportPlan(doc: GedcomDocument, now: Date = new Date()): ImportPlan {
  const warnings = [...doc.warnings];
  const living = inferLivingStatus(doc, now);
  const indiIds = new Set(doc.individuals.map((i) => i.xref));
  const stats: ImportStats = {
    people: doc.individuals.length,
    families: doc.families.length,
    relationships: 0,
    spouseLinks: 0,
    parentLinks: 0,
    nonBirthParentLinks: 0,
    sources: doc.sources.length,
    citations: doc.stats.citations,
    facts: doc.stats.facts,
    notes: 0,
    mediaLinks: 0,
    living: 0,
    approximateDates: 0,
    dateRanges: 0,
    unparsedDates: 0,
    alternateNames: 0,
    preservedCustomTags: 0,
  };

  const countDate = (value?: string) => {
    if (!value) return;
    const parsed = parseGedcomDate(value);
    if (!parsed) return;
    if (parsed.qualifier === 'phrase') stats.unparsedDates++;
    else if (['about', 'calculated', 'estimated'].includes(parsed.qualifier)) stats.approximateDates++;
    else if (['before', 'after', 'between', 'from', 'to', 'from-to'].includes(parsed.qualifier)) stats.dateRanges++;
  };

  const singleParentFacts = new Map<string, PersonFact[]>();

  // Families → relationships
  const relationships: PlannedRelationship[] = [];
  const relKeys = new Set<string>();
  const pediFromIndi = new Map<string, Pedigree>();
  for (const indi of doc.individuals) {
    for (const link of indi.famc) {
      if (link.pedigree) pediFromIndi.set(`${link.familyXref}|${indi.xref}`, link.pedigree);
    }
  }

  const addRel = (rel: PlannedRelationship) => {
    const key = rel.type === 'spouse'
      ? `s|${[rel.person1Key, rel.person2Key].sort().join('|')}`
      : `p|${rel.person1Key}|${rel.person2Key}`;
    if (rel.person1Key === rel.person2Key) return;
    if (relKeys.has(key)) return;
    relKeys.add(key);
    relationships.push(rel);
  };

  for (const fam of doc.families) {
    const husband = fam.husband && indiIds.has(fam.husband) ? fam.husband : undefined;
    const wife = fam.wife && indiIds.has(fam.wife) ? fam.wife : undefined;
    const facts = fam.facts.map((f, i) => mapFact(f, `${fam.xref}-f${i}`));
    fam.facts.forEach((f) => countDate(f.date));
    stats.mediaLinks += fam.media.length;

    if (husband && wife) {
      const marr = fam.facts.find((f) => f.tag === 'MARR');
      const div = fam.facts.find((f) => f.tag === 'DIV');
      const rel: PlannedRelationship = {
        type: 'spouse',
        person1Key: husband,
        person2Key: wife,
        marriageDate: gedcomDateToJsDate(parseGedcomDate(marr?.date)),
        divorceDate: gedcomDateToJsDate(parseGedcomDate(div?.date)),
        gedcomFamilyId: fam.xref,
      };
      if (marr?.date) rel.marriageDateText = clip(marr.date, LIMITS.dateText) ?? undefined;
      if (marr?.place) rel.marriagePlace = clip(marr.place, LIMITS.place) ?? undefined;
      if (div?.date) rel.divorceDateText = clip(div.date, LIMITS.dateText) ?? undefined;
      if (facts.length) rel.facts = facts;
      if (fam.notes.length) rel.notes = fam.notes;
      if (fam.citations.length) rel.citations = fam.citations.map(mapCitation);
      addRel(rel);
    } else {
      const parent = husband ?? wife;
      if (parent && facts.length) {
        singleParentFacts.set(parent, [...(singleParentFacts.get(parent) ?? []), ...facts]);
      }
    }

    for (const c of fam.children) {
      if (!indiIds.has(c.xref)) continue;
      const indiPedi = pediFromIndi.get(`${fam.xref}|${c.xref}`);
      for (const [parent, pedi] of [
        [husband, c.fatherPedigree ?? indiPedi],
        [wife, c.motherPedigree ?? indiPedi],
      ] as const) {
        if (!parent) continue;
        const rel: PlannedRelationship = {
          type: 'parent-child',
          person1Key: parent,
          person2Key: c.xref,
          marriageDate: null,
          divorceDate: null,
        };
        if (pedi && pedi !== 'birth') rel.pedigree = pedi;
        addRel(rel);
      }
    }
  }

  // Children listed only via INDI.FAMC (not in the family's CHIL list).
  const famById = new Map(doc.families.map((f) => [f.xref, f]));
  for (const indi of doc.individuals) {
    for (const link of indi.famc) {
      const fam = famById.get(link.familyXref);
      if (!fam || fam.children.some((c) => c.xref === indi.xref)) continue;
      for (const parent of [fam.husband, fam.wife]) {
        if (!parent || !indiIds.has(parent)) continue;
        const rel: PlannedRelationship = {
          type: 'parent-child',
          person1Key: parent,
          person2Key: indi.xref,
          marriageDate: null,
          divorceDate: null,
        };
        if (link.pedigree && link.pedigree !== 'birth') rel.pedigree = link.pedigree;
        addRel(rel);
      }
    }
  }

  for (const rel of relationships) {
    if (rel.type === 'spouse') stats.spouseLinks++;
    else {
      stats.parentLinks++;
      if (rel.pedigree) stats.nonBirthParentLinks++;
    }
  }
  stats.relationships = relationships.length;

  // Individuals → persons
  const persons: PlannedPerson[] = doc.individuals.map((indi) => {
    const name = primaryName(indi);
    const { first, middle } = splitGiven(name?.given ?? '');
    const birth = firstFact(indi, ['BIRT']);
    const death = firstFact(indi, ['DEAT']);
    const isLiving = living.get(indi.xref) ?? true;
    if (isLiving) stats.living++;

    indi.facts.forEach((f) => countDate(f.date));
    stats.notes += indi.notes.length;
    stats.mediaLinks += indi.media.length;
    stats.alternateNames += Math.max(0, indi.names.length - 1);
    stats.preservedCustomTags += indi.extra.filter((e) => e.t.startsWith('_')).length;

    const facts = [
      ...indi.facts.map((f, i) => mapFact(f, `${indi.xref}-f${i}`)),
      ...(singleParentFacts.get(indi.xref) ?? []),
    ];

    const places: string[] = [];
    for (const f of facts) {
      const place = clip(f.place, LIMITS.place);
      if (place && !places.includes(place) && places.length < LIMITS.places) places.push(place);
    }

    const altNames = indi.names
      .filter((n) => n !== name)
      .map((n) => clip([n.given, n.surname].filter(Boolean).join(' '), LIMITS.name))
      .filter((n): n is string => !!n)
      .slice(0, LIMITS.altNames);

    const genealogy = fitGenealogy(
      {
        gedcomId: indi.xref,
        names: indi.names.map(mapName),
        facts,
        notes: indi.notes,
        citations: indi.citations.map(mapCitation),
        media: indi.media.map(mapMedia),
        tags: indi.tags,
        extra: indi.extra,
      },
      warnings,
      indi.xref
    );

    return {
      key: indi.xref,
      firstName: clip(first, LIMITS.name) ?? 'Unknown',
      lastName: clip(name?.surname, LIMITS.name) ?? 'Unknown',
      middleName: clip(middle, LIMITS.name),
      gender: toGender(indi.sex),
      isLiving,
      birthDate: gedcomDateToJsDate(parseGedcomDate(birth?.date)),
      birthDateText: clip(birth?.date, LIMITS.dateText),
      birthPlace: clip(birth?.place, LIMITS.place),
      deathDate: gedcomDateToJsDate(parseGedcomDate(death?.date)),
      deathDateText: clip(death?.date, LIMITS.dateText),
      deathPlace: clip(death?.place, LIMITS.place),
      bio: clip(indi.notes[0], LIMITS.bio),
      places,
      altNames,
      genealogy,
    };
  });

  const sources: PlannedSource[] = doc.sources.map((s) => {
    const out: PlannedSource = { id: s.xref, gedcomId: s.xref, title: s.title.slice(0, 500) };
    if (s.author) out.author = s.author.slice(0, 1000);
    if (s.publication) out.publication = s.publication.slice(0, 2000);
    if (s.abbreviation) out.abbreviation = s.abbreviation.slice(0, 500);
    if (s.repository) out.repository = s.repository.slice(0, 500);
    if (s.callNumber) out.callNumber = s.callNumber.slice(0, 500);
    if (s.text) out.text = s.text.slice(0, 20000);
    if (s.notes.length) out.notes = s.notes.slice(0, 100);
    if (s.apid) out.apid = s.apid.slice(0, 200);
    if (s.media.length) out.media = s.media.map(mapMedia);
    if (s.extra.length) out.extra = s.extra;
    return out;
  });

  return {
    persons,
    relationships,
    sources,
    stats,
    warnings,
    header: doc.header,
    customTags: doc.customTags,
  };
}

/**
 * A good default home person after import: the person with the deepest known
 * ancestry (preferring deceased people, so charts open on visible data).
 */
export function suggestHomePerson(plan: Pick<ImportPlan, 'persons' | 'relationships'>): string | null {
  const parents = new Map<string, string[]>();
  for (const r of plan.relationships) {
    if (r.type === 'parent-child' && !r.pedigree) {
      parents.set(r.person2Key, [...(parents.get(r.person2Key) ?? []), r.person1Key]);
    }
  }
  const depth = new Map<string, number>();
  const visiting = new Set<string>();
  const depthOf = (key: string): number => {
    const known = depth.get(key);
    if (known !== undefined) return known;
    if (visiting.has(key)) return 0;
    visiting.add(key);
    let best = 0;
    for (const p of parents.get(key) ?? []) best = Math.max(best, depthOf(p));
    visiting.delete(key);
    depth.set(key, best + 1);
    return best + 1;
  };
  let bestKey: string | null = null;
  let bestScore = -1;
  for (const p of plan.persons) {
    const score = depthOf(p.key) * 2 + (p.isLiving ? 0 : 1);
    if (score > bestScore) {
      bestScore = score;
      bestKey = p.key;
    }
  }
  return bestKey;
}
