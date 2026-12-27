import type { Person, Relationship } from '@/lib/types';
import { EMPTY_GENEALOGY, type PersonGenealogy } from '@/lib/types/genealogy';
import { gedcomDateToJsDate, parseGedcomDate } from '@/lib/gedcom/date';
import { LookupError, type ResearchIO, type StepWrite } from './engine';
import { planFill, type ProfileValues } from './fill';
import type { JournalEntry } from './journal';
import type { LookupRequest } from './requests';
import type { ArchiveRecord, ExternalLink, ExternalPerson } from './types';

/** In-memory tree and sources for engine tests. All people here are invented. */

const stamp = (date: Date | null) => (date ? ({ toDate: () => date } as Person['birthDate']) : null);
const dateOf = (text: string | null | undefined) => gedcomDateToJsDate(parseGedcomDate(text));

export function person(id: string, firstName: string, lastName: string, more: Partial<Omit<Person, 'birthDate' | 'deathDate'>> = {}): Person {
  const zero = stamp(new Date(0))!;
  return {
    id, firstName, lastName, middleName: null, maidenName: null, gender: 'unknown', birthPlace: null, deathPlace: null, isLiving: false, profilePhotoUrl: null, bio: null,
    places: [], altNames: [], createdAt: zero, updatedAt: zero, birthDateText: null, deathDateText: null, ...more,
    birthDate: stamp(dateOf(more.birthDateText)), deathDate: stamp(dateOf(more.deathDateText)),
  };
}

export const childOf = (parentId: string, childId: string): Relationship =>
  ({ id: `${parentId}>${childId}`, type: 'parent-child', person1Id: parentId, person2Id: childId, marriageDate: null, divorceDate: null, createdAt: stamp(new Date(0))! });

export const spouseOf = (a: string, b: string): Relationship => ({ ...childOf(a, b), id: `${a}+${b}`, type: 'spouse' });

export function external(q: number, given: string, surname: string, born: number | null, died: number | null, more: Partial<ExternalPerson> = {}): ExternalPerson {
  return {
    id: `wd:Q${q}`, source: 'wikidata', url: `https://www.wikidata.org/wiki/Q${q}`, given, surname, fullName: `${given} ${surname}`, altNames: [], gender: 'unknown',
    birth: born ? { date: String(born), year: born } : undefined, death: died ? { date: String(died), year: died } : undefined, hasDeath: died !== null,
    parents: [], spouses: [], children: [], facts: [], ...more,
  };
}

export function world(people: ExternalPerson[]): Map<string, ExternalPerson> {
  const map = new Map(people.map((p) => [p.id, p]));
  for (const p of people) {
    for (const link of p.parents) {
      const parent = map.get(link.id);
      if (!parent) continue;
      link.name ??= parent.fullName;
      if (!parent.children.some((c) => c.id === p.id)) parent.children.push({ id: p.id, role: 'child', strength: link.strength, name: p.fullName });
    }
  }
  return map;
}

export const parent = (q: number, role: 'father' | 'mother', strength: ExternalLink['strength'] = 'cited'): ExternalLink => ({ id: `wd:Q${q}`, role, strength, ...(strength === 'cited' ? { basis: 'Parish history' } : {}) });

export interface FakeStore {
  persons: Person[];
  relationships: Relationship[];
  genealogy: Map<string, PersonGenealogy>;
  journal: JournalEntry[];
  lookups: LookupRequest[];
  maxWrites: number;
  /** Fail this many lookups before answering. */
  failNext: number;
  /** Called before every commit; may edit the store or throw. */
  beforeCommit?: (step: StepWrite) => void;
}

export function fakeStore(persons: Person[], relationships: Relationship[] = []): FakeStore {
  return { persons, relationships, genealogy: new Map(), journal: [], lookups: [], maxWrites: 0, failNext: 0 };
}

const profileOf = (p: Person): ProfileValues => ({
  birthDate: p.birthDate?.toDate() ?? null, birthDateText: p.birthDateText ?? null, birthPlace: p.birthPlace,
  deathDate: p.deathDate?.toDate() ?? null, deathDateText: p.deathDateText ?? null, deathPlace: p.deathPlace, bio: p.bio, profilePhotoUrl: p.profilePhotoUrl, places: p.places ?? [],
});

export function fakeIO(store: FakeStore, sources: { people?: Map<string, ExternalPerson>; marriages?: ArchiveRecord[]; births?: ArchiveRecord[] }): ResearchIO {
  let clock = Date.UTC(2026, 0, 1);
  const answer = (request: LookupRequest): unknown => {
    const people = [...(sources.people?.values() ?? [])];
    switch (request.op) {
      case 'people': return { people: people.filter((p) => request.ids.includes(p.id)) };
      case 'search': return { people: people.filter((p) => p.surname === request.surname && p.given.split(' ')[0] === request.given.split(' ')[0]) };
      case 'marriages': return { records: (sources.marriages ?? []).filter((r) => r.people.some((p) => p.role === 'groom' && p.surname === request.groom.surname && p.given === request.groom.given) && r.year! >= request.from && r.year! <= request.to) };
      case 'births': return { records: (sources.births ?? []).filter((r) => r.people.some((p) => p.role === 'child' && p.surname === request.child.surname)) };
      case 'biography': return { biography: { title: request.title, text: `About ${request.title}.`, url: 'https://en.wikipedia.org/wiki/X', license: 'CC BY-SA 4.0' } };
      case 'photo': return { photo: { file: request.file, imageUrl: 'https://upload.wikimedia.org/x.jpg', pageUrl: 'https://commons.wikimedia.org/wiki/File:X', author: 'A. Painter', license: 'Public domain' } };
      case 'library': return { leads: [] };
    }
  };
  return {
    tree: () => ({ persons: store.persons, relationships: store.relationships }),
    now: () => ++clock,
    wait: async () => undefined,
    async lookup<T>(request: LookupRequest) {
      store.lookups.push(request);
      if (store.failNext > 0) { store.failNext--; throw new LookupError('Source unavailable'); }
      return answer(request) as T;
    },
    async storePhoto(personId) { return { photoId: 'research-1', path: `photos/${personId}`, url: `https://firebasestorage.googleapis.com/${personId}` }; },
    async commit(step) {
      store.beforeCommit?.(step);
      store.maxWrites = Math.max(store.maxWrites, step.create.length * 3 + step.relate.length + step.fill.reduce((n, f) => n + 2 + (f.photo ? 1 : 0), 0) + 1);
      const have = new Set(store.persons.map((p) => p.id));
      if (step.requires.some((id) => !have.has(id))) return null;
      const create = step.create.filter((p) => !have.has(p.id));
      const rels = new Set(store.relationships.map((r) => r.id));
      const relate = step.relate.filter((r) => !rels.has(r.id));
      for (const p of create) store.genealogy.set(p.id, { ...EMPTY_GENEALOGY, facts: p.facts, citations: p.citations, extra: p.extra });
      const fills = step.fill.map((f) => {
        const target = store.persons.find((p) => p.id === f.personId)!;
        const result = planFill(f.personId, profileOf(target), store.genealogy.get(f.personId) ?? EMPTY_GENEALOGY, f.draft, f.photo?.url);
        if (result.genealogy) store.genealogy.set(f.personId, result.genealogy);
        const { birthDate, deathDate, ...rest } = result.profile;
        store.persons = store.persons.map((p) => (p.id === f.personId
          ? { ...p, ...rest, ...(birthDate !== undefined ? { birthDate: stamp(birthDate) } : {}), ...(deathDate !== undefined ? { deathDate: stamp(deathDate) } : {}) } : p));
        return result.filled;
      });
      store.persons = [...store.persons, ...create.map((p) => person(p.id, p.firstName, p.lastName, {
        gender: p.gender, birthDateText: p.birthDateText ?? null, birthPlace: p.birthPlace ?? null, deathDateText: p.deathDateText ?? null, deathPlace: p.deathPlace ?? null, places: p.places,
      }))];
      store.relationships = [...store.relationships, ...relate.map((r) => ({ ...childOf(r.person1Id, r.person2Id), ...r, marriageDate: null }))];
      const entry = { ...step.entry, adds: step.entry.adds?.filter((a) => create.some((p) => p.id === a.id)), fills: fills.filter((f) => Object.keys(f.set).length > 0 || f.facts.length > 0) };
      store.journal.push(JSON.parse(JSON.stringify(entry)) as JournalEntry);
      return entry;
    },
  };
}
