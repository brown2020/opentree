import type { Person } from '@/lib/types';
import type { PersonGenealogy } from '@/lib/types/genealogy';
import { makeNameScrubber } from '@/lib/ai/context';
import { isSearchable, lifeSpan, personName, yearOf } from '@/lib/research/drafts';
import { siblingsOf, type FamilyIndex } from '@/lib/tree/familyIndex';
import { displayGedcomDateString, jsDateToGedcom } from '@/lib/gedcom/date';
import { isTreatedAsLiving } from '@/lib/utils/personPrivacy';
import { archiveGuide } from './archives';
import { nameForms } from './names';

/**
 * FamilySearch's terms do not allow its data to be given to an AI model
 * without written permission, so anyone research took from there is left out
 * of everything the researcher and its second reader see.
 */
export function fromFamilySearch(person: Pick<Person, 'id'>, genealogy?: PersonGenealogy): boolean {
  if (person.id.startsWith('r-fs-')) return true;
  if (!genealogy) return false;
  return /research-familysearch|familysearch\.org/i.test(JSON.stringify([genealogy.citations, genealogy.facts, genealogy.extra, genealogy.names]));
}

export interface Brief {
  /** The text shown to the model. */
  text: string;
  /** T1, T2… to tree ids. T1 is always the subject. */
  refs: Map<string, string>;
  /** Living and otherwise withheld relatives, counted and never named. */
  withheld: number;
}

export interface BriefInput {
  index: FamilyIndex;
  subjectId: string;
  /** Genealogy of the subject and nearest relatives, where loaded. */
  genealogy: Map<string, PersonGenealogy>;
  now?: Date;
}

const dateText = (date: Person['birthDate'], text: string | null | undefined) =>
  displayGedcomDateString(text ?? (date ? jsDateToGedcom(date.toDate()) : null));

function describe(p: Person, scrub: (text: string) => string, genealogy?: PersonGenealogy): string {
  const parts = [
    `${[p.firstName, p.middleName, p.lastName].filter((v) => v && v !== 'Unknown').join(' ')}${p.maidenName ? ` (born ${p.maidenName})` : ''}`,
    p.gender !== 'unknown' ? p.gender : '',
    [dateText(p.birthDate, p.birthDateText), p.birthPlace].some(Boolean) ? `born ${[dateText(p.birthDate, p.birthDateText), p.birthPlace].filter(Boolean).join(', ')}` : 'birth unknown',
    [dateText(p.deathDate, p.deathDateText), p.deathPlace].some(Boolean) ? `died ${[dateText(p.deathDate, p.deathDateText), p.deathPlace].filter(Boolean).join(', ')}` : 'death unknown',
    p.altNames?.length ? `also written ${p.altNames.slice(0, 5).join(', ')}` : '',
  ];
  const facts = (genealogy?.facts ?? []).filter((f) => f.tag !== 'BIRT' && f.tag !== 'DEAT').slice(0, 14)
    .map((f) => [f.type ?? f.tag, f.value, displayGedcomDateString(f.date), f.place].filter(Boolean).join(', ').slice(0, 160)).map(scrub);
  return parts.filter(Boolean).join('; ') + (facts.length ? `. Recorded: ${facts.join(' | ')}` : '');
}

/** What the researcher is told about one person: deceased relatives only, nothing from FamilySearch. */
export function buildBrief({ index, subjectId, genealogy, now = new Date() }: BriefInput): Brief | null {
  const subject = index.byId.get(subjectId);
  if (!subject || !isSearchable(subject, now) || fromFamilySearch(subject, genealogy.get(subjectId))) return null;
  const refs = new Map<string, string>();
  let withheld = 0;
  const scrub = makeNameScrubber([...index.byId.values()].filter((p) => isTreatedAsLiving(p, now)));
  const line = (role: string, id: string): string | null => {
    const p = index.byId.get(id);
    if (!p) return null;
    if (isTreatedAsLiving(p, now) || fromFamilySearch(p, genealogy.get(id))) { withheld++; return null; }
    const ref = `T${refs.size + 1}`;
    refs.set(ref, id);
    return `${ref} ${role}: ${describe(p, scrub, genealogy.get(id))}`;
  };
  const group = (role: string, ids: string[]) => ids.slice(0, 16).map((id) => line(role, id)).filter((l): l is string => l !== null);
  const parents = (index.parents.get(subjectId) ?? []).map((p) => p.id);
  const lines = [
    line('subject', subjectId)!,
    ...group('parent', parents),
    ...group('spouse', index.spouses.get(subjectId) ?? []),
    ...group('child', index.children.get(subjectId) ?? []),
    ...group('brother or sister', siblingsOf(index, subjectId)),
    ...group('grandparent', parents.flatMap((id) => (index.parents.get(id) ?? []).map((p) => p.id))),
  ];
  const forms = nameForms(subject.firstName, subject.lastName);
  const relatives = [subjectId, ...parents, ...(index.children.get(subjectId) ?? [])].map((id) => index.byId.get(id)).filter((p): p is Person => Boolean(p) && !isTreatedAsLiving(p!, now));
  const places = relatives.flatMap((p) => [p.birthPlace, p.deathPlace, ...(p.places ?? [])]);
  const missing = [
    parents.length < 2 && 'parents', !yearOf(subject.birthDate, subject.birthDateText) && 'birth', !subject.birthPlace && 'birthplace',
    !yearOf(subject.deathDate, subject.deathDateText) && 'death', !(index.spouses.get(subjectId)?.length) && 'spouse',
  ].filter(Boolean);
  const text = [
    'IN THE TREE', ...lines,
    withheld > 0 ? `(${withheld} living or restricted ${withheld === 1 ? 'relative is' : 'relatives are'} withheld and must not be guessed at.)` : '',
    `STILL MISSING FOR T1: ${missing.length ? missing.join(', ') : 'nothing basic; look for life events and records'}`,
    forms.given.length || forms.surname.length ? `OTHER FORMS THE NAME MAY TAKE: ${[forms.given.length && `given name ${forms.given.join(', ')}`, forms.surname.length && `surname ${forms.surname.join(', ')}`].filter(Boolean).join('; ')}` : '',
    'RECORDS TO EXPECT', archiveGuide(places, yearOf(subject.birthDate, subject.birthDateText)),
  ].filter(Boolean).join('\n');
  return { text, refs, withheld };
}

export const subjectLabel = (p: Person) => {
  const life = lifeSpan(yearOf(p.birthDate, p.birthDateText), yearOf(p.deathDate, p.deathDateText));
  return `${personName(p)}${life ? ` (${life})` : ''}`;
};
