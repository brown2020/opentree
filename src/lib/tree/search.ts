import type { Person } from '@/lib/types';
import { gedcomDateStringYear } from '@/lib/gedcom/date';
import { isTreatedAsLiving } from '@/lib/utils/personPrivacy';

export interface PeopleSearchCriteria {
  name?: string;
  /** Exact surname (from the surname index). */
  surname?: string;
  birthFrom?: number | null;
  birthTo?: number | null;
  deathFrom?: number | null;
  deathTo?: number | null;
  place?: string;
  gender?: Person['gender'] | 'any';
  status?: 'any' | 'living' | 'deceased';
  /** Match names that sound alike (Soundex), e.g. Smith ≈ Smyth. */
  soundsLike?: boolean;
}

/** American Soundex code, e.g. "Robert" → "R163". */
export function soundex(value: string): string {
  const letters = value.toUpperCase().replace(/[^A-Z]/g, '');
  if (!letters) return '';
  const codes: Record<string, string> = {
    B: '1', F: '1', P: '1', V: '1',
    C: '2', G: '2', J: '2', K: '2', Q: '2', S: '2', X: '2', Z: '2',
    D: '3', T: '3', L: '4', M: '5', N: '5', R: '6',
  };
  let result = letters[0];
  let last = codes[letters[0]] ?? '';
  for (let i = 1; i < letters.length && result.length < 4; i++) {
    const ch = letters[i];
    const code = codes[ch] ?? '';
    if (code && code !== last) result += code;
    if (ch !== 'H' && ch !== 'W') last = code;
  }
  return result.padEnd(4, '0');
}

function normalize(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function birthYearOf(person: Person): number | null {
  return person.birthDate?.toDate().getFullYear() ?? gedcomDateStringYear(person.birthDateText);
}

export function deathYearOf(person: Person): number | null {
  return person.deathDate?.toDate().getFullYear() ?? gedcomDateStringYear(person.deathDateText);
}

export function personPlaces(person: Person): string[] {
  const set = new Set<string>();
  for (const p of [person.birthPlace, person.deathPlace, ...(person.places ?? [])]) {
    if (p && p.trim()) set.add(p.trim());
  }
  return [...set];
}

interface Prepared {
  person: Person;
  nameParts: string[];
  nameSoundex: Set<string>;
  surname: string;
  places: string;
  birthYear: number | null;
  deathYear: number | null;
  living: boolean;
}

/** Precompute normalized fields once; searching 3,000 prepared people takes ~1ms. */
export function prepareSearch(persons: Person[]): Prepared[] {
  return persons.map((person) => {
    const names = [
      person.firstName,
      person.middleName,
      person.lastName,
      person.maidenName,
      ...(person.altNames ?? []),
    ];
    const nameParts = names.flatMap((n) => normalize(n).split(/[\s-]+/)).filter(Boolean);
    return {
      person,
      nameParts,
      nameSoundex: new Set(nameParts.map(soundex)),
      surname: normalize(person.lastName),
      places: personPlaces(person).map(normalize).join(' | '),
      birthYear: birthYearOf(person),
      deathYear: deathYearOf(person),
      living: isTreatedAsLiving(person),
    };
  });
}

function inRange(year: number | null, from?: number | null, to?: number | null): boolean {
  if (from == null && to == null) return true;
  if (year == null) return false;
  if (from != null && year < from) return false;
  if (to != null && year > to) return false;
  return true;
}

export function searchPeople(prepared: Prepared[], criteria: PeopleSearchCriteria): Person[] {
  const tokens = normalize(criteria.name).split(/\s+/).filter(Boolean);
  const tokenSoundex = tokens.map(soundex);
  const surname = normalize(criteria.surname);
  const place = normalize(criteria.place);

  const results = prepared.filter((p) => {
    if (surname && p.surname !== surname) return false;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const matched =
        p.nameParts.some((part) => part.startsWith(token)) ||
        (criteria.soundsLike && token.length > 1 && p.nameSoundex.has(tokenSoundex[i]));
      if (!matched) return false;
    }
    if (place && !p.places.includes(place)) return false;
    if (!inRange(p.birthYear, criteria.birthFrom, criteria.birthTo)) return false;
    if (!inRange(p.deathYear, criteria.deathFrom, criteria.deathTo)) return false;
    if (criteria.gender && criteria.gender !== 'any' && p.person.gender !== criteria.gender) return false;
    if (criteria.status === 'living' && !p.living) return false;
    if (criteria.status === 'deceased' && p.living) return false;
    return true;
  });

  return results
    .sort(
      (a, b) =>
        a.surname.localeCompare(b.surname) ||
        normalize(a.person.firstName).localeCompare(normalize(b.person.firstName)) ||
        (a.birthYear ?? 9999) - (b.birthYear ?? 9999)
    )
    .map((p) => p.person);
}

export interface SurnameEntry {
  surname: string;
  count: number;
  earliest: number | null;
  latest: number | null;
}

export function surnameIndex(persons: Person[]): SurnameEntry[] {
  const map = new Map<string, SurnameEntry>();
  for (const person of persons) {
    const surname = person.lastName.trim();
    if (!surname || surname === 'Unknown') continue;
    const key = surname.toLowerCase();
    const entry = map.get(key) ?? { surname, count: 0, earliest: null, latest: null };
    entry.count++;
    const year = birthYearOf(person);
    if (year !== null) {
      entry.earliest = entry.earliest === null ? year : Math.min(entry.earliest, year);
      entry.latest = entry.latest === null ? year : Math.max(entry.latest, year);
    }
    map.set(key, entry);
  }
  return [...map.values()].sort((a, b) => a.surname.localeCompare(b.surname));
}

export interface PlaceEntry {
  place: string;
  count: number;
}

export interface PlaceRegion {
  region: string;
  count: number;
  places: PlaceEntry[];
}

export const REGION_ALIASES: Record<string, string> = {
  'united states': 'USA',
  'united states of america': 'USA',
  'u.s.a.': 'USA',
  'u.s.a': 'USA',
  us: 'USA',
  'u.s.': 'USA',
  uk: 'United Kingdom',
  'great britain': 'United Kingdom',
  deutschland: 'Germany',
};

/** Places grouped by their last component (usually the country). Counts people, not facts. */
export function placeIndex(persons: Person[]): PlaceRegion[] {
  const placeCounts = new Map<string, number>();
  for (const person of persons) {
    for (const place of personPlaces(person)) {
      placeCounts.set(place, (placeCounts.get(place) ?? 0) + 1);
    }
  }
  const regions = new Map<string, PlaceRegion>();
  for (const [place, count] of placeCounts) {
    const parts = place.split(',').map((p) => p.trim()).filter(Boolean);
    const last = parts[parts.length - 1] ?? place;
    const region = REGION_ALIASES[last.toLowerCase()] ?? last;
    const entry = regions.get(region) ?? { region, count: 0, places: [] };
    entry.count += count;
    entry.places.push({ place, count });
    regions.set(region, entry);
  }
  for (const r of regions.values()) r.places.sort((a, b) => b.count - a.count || a.place.localeCompare(b.place));
  return [...regions.values()].sort((a, b) => b.count - a.count);
}
