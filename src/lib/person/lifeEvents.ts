import type { Person, PersonEvent } from '@/lib/types';
import type { PersonCitation, PersonGenealogy } from '@/lib/types/genealogy';
import { factLabel } from '@/lib/gedcom/factTypes';
import {
  dateSortKey,
  dateYear,
  displayGedcomDateString,
  jsDateToGedcom,
  parseGedcomDate,
} from '@/lib/gedcom/date';
import { chartParents, pairKey, type FamilyIndex } from '@/lib/tree/familyIndex';

export interface LifeEvent {
  key: string;
  label: string;
  date: string;
  sortKey: number | null;
  place?: string;
  /** "Age 23" or "Age ~23" for approximate dates. */
  age?: string;
  description?: string;
  citations: PersonCitation[];
  notes: string[];
  kind: 'fact' | 'family' | 'manual';
  relatedPersonId?: string;
  /** GEDCOM tag for facts (BIRT, OCCU…), or a family event code (CHILD_BIRTH, SPOUSE_DEATH, PARENT_DEATH). */
  tag?: string;
  /** The fact's own value, e.g. the occupation for OCCU. */
  value?: string;
  /** Original GEDCOM date text, e.g. "ABT 1850". */
  rawDate?: string;
}

function relationWord(person: Person, male: string, female: string, neutral: string) {
  return person.gender === 'male' ? male : person.gender === 'female' ? female : neutral;
}

function ageLabel(birth: ReturnType<typeof parseGedcomDate>, event: ReturnType<typeof parseGedcomDate>): string | undefined {
  const b = dateYear(birth);
  const e = dateYear(event);
  if (b === null || e === null || e < b || !birth || !event) return undefined;
  let age = e - b;
  const bs = birth.start;
  const es = event.start;
  const exact = birth.qualifier === 'exact' && event.qualifier === 'exact';
  if (exact && bs?.month && es?.month && (es.month < bs.month || (es.month === bs.month && (es.day ?? 1) < (bs.day ?? 1)))) {
    age -= 1;
  }
  if (age > 125) return undefined;
  return exact && bs?.month && es?.month ? `Age ${age}` : `Age ~${age}`;
}

function dateText(ts: { toDate(): Date } | null | undefined, text?: string | null): string | undefined {
  if (text) return text;
  const d = ts?.toDate();
  return d ? jsDateToGedcom(d) : undefined;
}

/**
 * The person's life as a sorted list of events: their own facts (imported
 * or entered), marriages, children's births, and deaths of spouses and
 * parents (as Ancestry's LifeStory does). Only relatives the viewer may see
 * contribute family events.
 */
export function buildLifeEvents(input: {
  person: Person;
  genealogy: PersonGenealogy | null;
  index: FamilyIndex;
  manualEvents?: PersonEvent[];
  canView: (person: Person) => boolean;
}): LifeEvent[] {
  const { person, genealogy, index, manualEvents = [], canView } = input;
  const events: LifeEvent[] = [];
  const birthText = dateText(person.birthDate, person.birthDateText);
  const birth = parseGedcomDate(birthText);
  const deathText = dateText(person.deathDate, person.deathDateText);
  const lifeEnd = dateSortKey(parseGedcomDate(deathText));

  const add = (e: Omit<LifeEvent, 'sortKey' | 'date' | 'citations' | 'notes'> & { rawDate?: string; citations?: PersonCitation[]; notes?: string[] }) => {
    const parsed = parseGedcomDate(e.rawDate);
    events.push({
      ...e,
      rawDate: e.rawDate,
      date: displayGedcomDateString(e.rawDate),
      sortKey: dateSortKey(parsed),
      age: 'age' in e ? e.age : e.kind !== 'family' || e.label.startsWith('Marriage') ? ageLabel(birth, parsed) : undefined,
      citations: e.citations ?? [],
      notes: e.notes ?? [],
    });
  };

  const facts = genealogy?.facts ?? [];

  // Profile birth/death win over imported ones, which may be stale after an edit.
  if (birthText || person.birthPlace) {
    const imported = facts.find((f) => f.tag === 'BIRT');
    add({ key: 'birth', tag: 'BIRT', label: 'Birth', rawDate: birthText, place: person.birthPlace ?? imported?.place, kind: 'fact', citations: imported?.citations, notes: imported?.notes, age: undefined });
  }
  for (const f of facts) {
    if (f.tag === 'BIRT' || (f.tag === 'DEAT' && (deathText || person.deathPlace))) continue;
    const description = [f.value, f.cause ? `Cause: ${f.cause}` : '', f.agency ?? '', f.address ?? '']
      .filter(Boolean)
      .join(' · ');
    add({
      key: f.id,
      tag: f.tag,
      value: f.value,
      label: factLabel(f.tag, f.type),
      rawDate: f.date,
      place: f.place,
      description: f.type && f.tag !== 'EVEN' && f.tag !== 'FACT' ? [f.type, description].filter(Boolean).join(' · ') : description || undefined,
      kind: 'fact',
      citations: f.citations,
      notes: f.notes,
    });
  }
  if (deathText || person.deathPlace) {
    const imported = facts.find((f) => f.tag === 'DEAT');
    add({
      key: 'death',
      tag: 'DEAT',
      label: 'Death',
      rawDate: deathText,
      place: person.deathPlace ?? imported?.place,
      description: imported?.cause ? `Cause: ${imported.cause}` : undefined,
      kind: 'fact',
      citations: imported?.citations,
      notes: imported?.notes,
    });
  }

  for (const e of manualEvents) {
    if ((e.type === 'birth' && birthText) || (e.type === 'death' && deathText)) continue;
    add({
      key: `manual-${e.id}`,
      tag: `manual:${e.type}`,
      label: e.title,
      rawDate: e.date ? jsDateToGedcom(e.date.toDate()) : undefined,
      place: e.place ?? undefined,
      description: e.description ?? undefined,
      kind: 'manual',
    });
  }

  // Family events
  for (const spouseId of index.spouses.get(person.id) ?? []) {
    const spouse = index.byId.get(spouseId);
    if (!spouse) continue;
    const rel = index.spouseRel.get(pairKey(person.id, spouseId));
    const visible = canView(spouse) && canView(person);
    const name = `${spouse.firstName} ${spouse.lastName}`;
    if (rel && visible && (rel.marriageDateText || rel.marriageDate || rel.marriagePlace)) {
      const marriageFact = rel.facts?.find((f) => f.tag === 'MARR');
      add({
        key: `marr-${spouseId}`,
        tag: 'MARR',
        label: `Marriage to ${name}`,
        rawDate: dateText(rel.marriageDate, rel.marriageDateText),
        place: rel.marriagePlace ?? undefined,
        kind: 'family',
        relatedPersonId: spouseId,
        citations: marriageFact?.citations,
      });
    }
    if (rel && visible && (rel.divorceDateText || rel.divorceDate)) {
      add({ key: `div-${spouseId}`, tag: 'DIV', label: `Divorce from ${name}`, rawDate: dateText(rel.divorceDate, rel.divorceDateText), kind: 'family', relatedPersonId: spouseId });
    }
    const spouseDeath = dateText(spouse.deathDate, spouse.deathDateText);
    const key = dateSortKey(parseGedcomDate(spouseDeath));
    if (visible && spouseDeath && (lifeEnd === null || key === null || key <= lifeEnd)) {
      add({ key: `sdeath-${spouseId}`, tag: 'SPOUSE_DEATH', label: `Death of ${relationWord(spouse, 'husband', 'wife', 'spouse')} ${spouse.firstName}`, rawDate: spouseDeath, place: spouse.deathPlace ?? undefined, kind: 'family', relatedPersonId: spouseId });
    }
  }

  for (const childId of index.children.get(person.id) ?? []) {
    const child = index.byId.get(childId);
    if (!child || !canView(child)) continue;
    const childBirth = dateText(child.birthDate, child.birthDateText);
    if (!childBirth) continue;
    add({
      key: `cbirth-${childId}`,
      tag: 'CHILD_BIRTH',
      label: `Birth of ${relationWord(child, 'son', 'daughter', 'child')} ${child.firstName}`,
      rawDate: childBirth,
      place: child.birthPlace ?? undefined,
      kind: 'family',
      relatedPersonId: childId,
    });
  }

  for (const parentId of chartParents(index, person.id)) {
    const parent = parentId ? index.byId.get(parentId) : undefined;
    if (!parent || !canView(parent)) continue;
    const parentDeath = dateText(parent.deathDate, parent.deathDateText);
    const key = dateSortKey(parseGedcomDate(parentDeath));
    const birthKey = dateSortKey(birth);
    if (!parentDeath || key === null || (birthKey !== null && key < birthKey) || (lifeEnd !== null && key > lifeEnd)) continue;
    add({
      key: `pdeath-${parentId}`,
      tag: 'PARENT_DEATH',
      label: `Death of ${relationWord(parent, 'father', 'mother', 'parent')} ${parent.firstName}`,
      rawDate: parentDeath,
      place: parent.deathPlace ?? undefined,
      kind: 'family',
      relatedPersonId: parent.id,
    });
  }

  // Stable sort: dated events chronologically; undated facts keep file order after them.
  return events
    .map((e, i) => ({ e, i }))
    .sort((a, b) => {
      const ka = a.e.sortKey;
      const kb = b.e.sortKey;
      if (a.e.key === 'birth') return -1;
      if (b.e.key === 'birth') return 1;
      if (ka !== null && kb !== null && ka !== kb) return ka - kb;
      if (ka === null && kb !== null) return 1;
      if (kb === null && ka !== null) return -1;
      return a.i - b.i;
    })
    .map(({ e }) => e);
}

/** Ancestry record URL for an _APID value like "1,7602::123456789", or null. */
export function ancestryRecordUrl(apid: string | undefined): string | null {
  if (!apid) return null;
  const match = /^\d+,(\d+)::(\d+)$/.exec(apid.trim());
  if (!match || match[2] === '0') return null;
  return `https://www.ancestry.com/discoveryui-content/view/${match[2]}:${match[1]}`;
}

export interface SourceGroup {
  key: string;
  title: string;
  sourceId?: string;
  citations: (PersonCitation & { supports: string[] })[];
}

/** Every citation on the person, grouped by source, noting which facts each supports. */
export function collectSources(genealogy: PersonGenealogy | null, events: LifeEvent[]): SourceGroup[] {
  const groups = new Map<string, SourceGroup>();
  const addCitation = (c: PersonCitation, support: string) => {
    const key = c.sourceId ?? c.sourceTitle ?? 'Untitled source';
    const group = groups.get(key) ?? { key, title: c.sourceTitle ?? 'Untitled source', sourceId: c.sourceId, citations: [] };
    const existing = group.citations.find((x) => x.page === c.page && x.apid === c.apid && x.text === c.text);
    if (existing) {
      if (!existing.supports.includes(support)) existing.supports.push(support);
    } else {
      group.citations.push({ ...c, supports: [support] });
    }
    groups.set(key, group);
  };
  for (const c of genealogy?.citations ?? []) addCitation(c, 'Person');
  for (const n of genealogy?.names ?? []) for (const c of n.citations ?? []) addCitation(c, 'Name');
  for (const e of events) for (const c of e.citations) addCitation(c, e.label);
  return [...groups.values()].sort((a, b) => a.title.localeCompare(b.title));
}
