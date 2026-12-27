import type { Person, Relationship } from '@/lib/types';
import type { PersonGenealogy } from '@/lib/types/genealogy';
import { buildLifeEvents, collectSources, type SourceGroup } from '@/lib/person/lifeEvents';
import { buildLifeStory, type LifeStory } from '@/lib/person/lifeStory';
import { buildFamilyIndex, chartParents, neighborhood, type FamilyIndex } from '@/lib/tree/familyIndex';
import { getPersonLifespanLabel, isTreatedAsLiving } from '@/lib/utils/personPrivacy';

/**
 * The family book: chapters for the direct line, then everyone from A to Z.
 * It is put together from the tree alone, so every sentence can be traced and
 * nothing is stored or sent anywhere to make it.
 */

export interface BookPart { title: string; personIds: string[] }

const generationTitle = (n: number) =>
  n === 1 ? 'Parents' : n === 2 ? 'Grandparents' : n === 3 ? 'Great-grandparents' : `${n - 2}× great-grandparents`;

/** The people a book may show. Living people are left out unless the family asks for them. */
export function bookIndex(persons: Person[], relationships: Relationship[], withLiving: boolean): FamilyIndex {
  return buildFamilyIndex(withLiving ? persons : persons.filter((p) => !isTreatedAsLiving(p)), relationships);
}

/** One part per generation back from the home person, fathers and mothers side by side. */
export function bookParts(full: FamilyIndex, shown: FamilyIndex, homeId: string, generations: number): BookPart[] {
  const home = full.byId.get(homeId);
  if (!home) return [];
  const parts: BookPart[] = shown.byId.has(homeId) ? [{ title: 'Where the book begins', personIds: [homeId] }] : [];
  const seen = new Set([homeId]);
  let line = [homeId];
  for (let n = 1; n <= generations && line.length > 0; n++) {
    line = line.flatMap((id) => chartParents(full, id)).filter((id): id is string => id !== null && !seen.has(id) && Boolean(seen.add(id)));
    const personIds = line.filter((id) => shown.byId.has(id));
    if (personIds.length > 0) parts.push({ title: generationTitle(n), personIds });
  }
  if (seen.size > 1 && parts.length > 0) return parts;
  // Nothing is known of this person's parents: tell about those closest to them instead.
  const near = [...neighborhood(full, homeId, 40)].filter((id) => shown.byId.has(id)).slice(0, 24);
  return near.length > 0 ? [{ title: 'The family', personIds: near }] : [];
}

export interface BookEntry { id: string; name: string; sortName: string; life: string; lines: string[] }

const nameOf = (p: Person | undefined) => (p ? [p.firstName, p.lastName].filter((v) => v && v !== 'Unknown').join(' ') || 'Unknown' : '');
const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** Short entries for everyone, by surname, like an encyclopedia. */
export function bookEntries(index: FamilyIndex): BookEntry[] {
  const names = (ids: (string | null)[]) => ids.map((id) => nameOf(index.byId.get(id ?? ''))).filter((n) => n && n !== 'Unknown');
  return [...index.byId.values()].map((p) => {
    const born = [p.birthPlace && `Born in ${p.birthPlace}`, p.deathPlace && `${p.birthPlace ? 'died' : 'Died'} in ${p.deathPlace}`].filter(Boolean).join('; ');
    const parents = names(chartParents(index, p.id));
    const spouses = names(index.spouses.get(p.id) ?? []);
    const children = (index.children.get(p.id) ?? []).map((id) => index.byId.get(id)?.firstName ?? '').filter(Boolean);
    const child = p.gender === 'male' ? 'Son' : p.gender === 'female' ? 'Daughter' : 'Child';
    return {
      id: p.id, name: nameOf(p), sortName: [p.lastName === 'Unknown' ? '' : p.lastName, [p.firstName, p.middleName].filter(Boolean).join(' ')].filter(Boolean).join(', '), life: getPersonLifespanLabel(p, true),
      lines: [born, parents.length > 0 && `${child} of ${list(parents)}`, spouses.length > 0 && `Married ${list(spouses)}`, children.length > 0 && `Children: ${children.join(', ')}`].filter((l): l is string => Boolean(l)).map((l) => `${l}.`),
    };
  }).sort((a, b) => a.sortName.localeCompare(b.sortName));
}

export interface Chapter {
  id: string;
  name: string;
  life: string;
  maiden: string | null;
  /** The biography someone wrote or kept, if there is one. */
  about: string[];
  credit: { label: string; url: string } | null;
  story: LifeStory;
  sources: SourceGroup[];
}

/** "From Wikipedia, CC BY-SA 4.0: https://…" at the end of a biography becomes a link. */
export function splitCredit(bio: string) {
  const match = /\n*From ([^\n]+?): (https:\/\/\S+)\s*$/.exec(bio);
  return match ? { text: bio.slice(0, match.index).trim(), credit: { label: match[1], url: match[2] } } : { text: bio.trim(), credit: null };
}

export function buildChapter(person: Person, genealogy: PersonGenealogy | null, index: FamilyIndex): Chapter {
  const events = buildLifeEvents({ person, genealogy, index, canView: (p) => index.byId.has(p.id) });
  const sources = collectSources(genealogy, events);
  const about = splitCredit(person.bio ?? '');
  return {
    id: person.id, name: [person.firstName, person.middleName, person.lastName].filter((v) => v && v !== 'Unknown').join(' ') || 'Unknown', life: getPersonLifespanLabel(person, true), maiden: person.maidenName,
    about: about.text ? about.text.split(/\s*\n\s*/) : [], credit: about.credit, story: buildLifeStory({ person, events, sources, index }), sources,
  };
}

/** Sentences small enough to be read aloud one at a time. */
export const sentences = (text: string): string[] => text.trim().split(/(?<=[.!?]["”’)]*)\s+/).filter(Boolean);

export interface Spoken { id: string; text: string }
/** What is read aloud for a chapter; the ids match the marks on the page. */
export function spokenChapter(c: Chapter): Spoken[] {
  const years = c.life.replace(' – ', ' to ').replace(/\babt\./g, 'about').replace(/\bbef\./g, 'before').replace(/\baft\./g, 'after').replace(/^b\. /, 'born ').replace(/^d\. /, 'died ');
  return [
    { id: `${c.id}-name`, text: `${c.name}${years ? `, ${years}` : ''}.` },
    ...c.about.flatMap((p, i) => sentences(p).map((text, j) => ({ id: `${c.id}-about-${i}-${j}`, text }))),
    ...c.story.paragraphs.flatMap((p, i) => p.map((s, j) => ({ id: `${c.id}-story-${i}-${j}`, text: s.text.replace(/\(b\. (\d+)\)/g, '(born $1)') }))),
  ];
}
