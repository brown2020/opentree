import type { PersonCitation, PersonFact, PersonGenealogy } from '@/lib/types/genealogy';
import { parseGedcomDate, gedcomDateToJsDate, jsDateToGedcom } from '@/lib/gedcom/date';
import type { PersonDraft } from './drafts';
import { fingerprint, type FilledPerson } from './journal';
import { fold } from './names';

/** The profile fields research may fill, as plain values. */
export interface ProfileValues {
  birthDate: Date | null;
  birthDateText: string | null;
  birthPlace: string | null;
  deathDate: Date | null;
  deathDateText: string | null;
  deathPlace: string | null;
  bio: string | null;
  profilePhotoUrl: string | null;
  places: string[];
}

export interface FillResult {
  profile: Partial<ProfileValues>;
  genealogy: PersonGenealogy | null;
  filled: FilledPerson;
}

/** Family papers have no address, so their citations go by source. */
const citationKey = (c: PersonCitation) => c.url ?? (c.sourceId ? `source:${c.sourceId}` : '');

const dateKey = (date: Date | null, text: string | null) => text ?? (date ? jsDateToGedcom(date) : '');

/** The stored value a fingerprint covers; the same function is used when filling and when undoing. */
export function filledValue(field: string, p: ProfileValues): string {
  if (field === 'birthDate') return dateKey(p.birthDate, p.birthDateText);
  if (field === 'deathDate') return dateKey(p.deathDate, p.deathDateText);
  const value = p[field as 'birthPlace' | 'deathPlace' | 'bio' | 'profilePhotoUrl'];
  return typeof value === 'string' ? value : '';
}

/**
 * Work out what research may add to someone already in the tree. Only blank
 * fields are filled, and a birth or death citation is attached only when the
 * tree's own date agrees with it, so a source is never credited with a value
 * it does not support.
 */
export function planFill(personId: string, current: ProfileValues, genealogy: PersonGenealogy, draft: Partial<PersonDraft>, photoUrl?: string): FillResult {
  const profile: Partial<ProfileValues> = {};
  const set: Record<string, string> = {};
  const after = () => ({ ...current, ...profile });
  const mark = (field: string) => { set[field] = fingerprint(filledValue(field, after())); };

  for (const [date, text, value] of [['birthDate', 'birthDateText', draft.birthDateText], ['deathDate', 'deathDateText', draft.deathDateText]] as const) {
    if (!value || current[date] || current[text]) continue;
    profile[date] = gedcomDateToJsDate(parseGedcomDate(value));
    profile[text] = value;
    mark(date);
  }
  for (const [field, value] of [['birthPlace', draft.birthPlace], ['deathPlace', draft.deathPlace], ['bio', draft.bio], ['profilePhotoUrl', photoUrl]] as const) {
    if (!value || current[field]) continue;
    profile[field] = value;
    mark(field);
  }
  const newPlaces = (draft.places ?? []).filter((p) => !current.places.includes(p)).slice(0, Math.max(0, 50 - current.places.length));
  if (newPlaces.length > 0) {
    profile.places = [...current.places, ...newPlaces];
    set.places = JSON.stringify(newPlaces);
  }

  const now = after();
  const agrees = (f: PersonFact) => {
    if (f.tag !== 'BIRT' && f.tag !== 'DEAT') return true;
    const own = dateKey(...(f.tag === 'BIRT' ? [now.birthDate, now.birthDateText] as const : [now.deathDate, now.deathDateText] as const));
    return !genealogy.facts.some((g) => g.tag === f.tag && (g.date || !f.date)) && (f.date ?? '') === own;
  };
  const facts = (draft.facts ?? []).filter((f) =>
    agrees(f) && !genealogy.facts.some((g) => g.id === f.id || (g.tag === f.tag && f.value && fold(g.value ?? '') === fold(f.value))));
  const citations = (draft.citations ?? []).filter((c) => !genealogy.citations.some((g) => g.url === c.url && g.sourceId === c.sourceId));
  const extra = (draft.extra ?? []).filter((t) => !genealogy.extra.some((g) => g.t === t.t && g.v === t.v));
  if (extra.length > 0) set.extra = JSON.stringify(extra.map((t) => t.v));

  const notes = (draft.notes ?? []).filter((n) => !genealogy.notes.includes(n));
  if (notes.length > 0) set.notes = JSON.stringify(notes.map(fingerprint));

  const changed = facts.length > 0 || citations.length > 0 || extra.length > 0 || notes.length > 0;
  return {
    profile,
    genealogy: changed ? { ...genealogy, facts: [...genealogy.facts, ...facts], citations: [...genealogy.citations, ...citations], extra: [...genealogy.extra, ...extra], notes: [...genealogy.notes, ...notes] } : null,
    filled: { id: personId, set, facts: facts.map((f) => f.id), citations: citations.map(citationKey).filter(Boolean) },
  };
}

/** Reverse a fill, leaving anything the user has changed since. */
export function planUnfill(current: ProfileValues, genealogy: PersonGenealogy | null, filled: FilledPerson): { profile: Partial<ProfileValues>; genealogy: PersonGenealogy | null } {
  const profile: Partial<ProfileValues> = {};
  for (const [field, print] of Object.entries(filled.set)) {
    if (field === 'extra' || field === 'notes') continue;
    if (field === 'places') {
      const ours = new Set(JSON.parse(print) as string[]);
      profile.places = current.places.filter((p) => !ours.has(p));
      continue;
    }
    if (fingerprint(filledValue(field, current)) !== print) continue;
    if (field === 'birthDate') { profile.birthDate = null; profile.birthDateText = null; }
    else if (field === 'deathDate') { profile.deathDate = null; profile.deathDateText = null; }
    else profile[field as 'bio'] = null;
  }
  if (!genealogy) return { profile, genealogy: null };
  const facts = new Set(filled.facts);
  const urls = new Set(filled.citations);
  const ids = new Set(filled.set.extra ? (JSON.parse(filled.set.extra) as string[]) : []);
  const notes = new Set(filled.set.notes ? (JSON.parse(filled.set.notes) as string[]) : []);
  return {
    profile,
    genealogy: {
      ...genealogy,
      notes: genealogy.notes.filter((n) => !notes.has(fingerprint(n))),
      facts: genealogy.facts.filter((f) => !facts.has(f.id)),
      citations: genealogy.citations.filter((c) => !urls.has(citationKey(c))),
      extra: genealogy.extra.filter((t) => !(t.t === 'EXID' && t.v && ids.has(t.v))),
    },
  };
}
