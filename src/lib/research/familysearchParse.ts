import type { Gender } from '@/lib/types';
import { formatGedcomDateValue, gedcomDateStringYear, parseGedcomDate } from '@/lib/gedcom/date';
import { splitDisplayName } from './names';
import type { ExternalEvent, ExternalLink, ExternalPerson } from './types';

/**
 * FamilySearch Family Tree responses (GEDCOM X JSON), as documented at
 * developers.familysearch.org for "Read Ancestry" and "Search Tree Persons".
 */
export interface FamilySearchPerson {
  id: string;
  living?: boolean;
  names?: { nameForms?: { fullText?: string; parts?: { type?: string; value?: string }[] }[] }[];
  display?: {
    name?: string;
    gender?: string;
    birthDate?: string;
    birthPlace?: string;
    deathDate?: string;
    deathPlace?: string;
    ascendancyNumber?: string;
  };
}

/** FamilySearch's own rule: people born within 110 years may be living. */
const FAMILYSEARCH_LIVING_YEARS = 110;

function event(date: string | undefined, place: string | undefined): ExternalEvent | undefined {
  if (!date && !place) return undefined;
  const parsed = parseGedcomDate(date);
  return {
    date: parsed && parsed.qualifier !== 'phrase' ? formatGedcomDateValue(parsed) : undefined,
    year: gedcomDateStringYear(date) ?? undefined,
    place: place ? { name: place.slice(0, 200), country: place.split(',').pop()?.trim() } : undefined,
  };
}

const GENDER: Record<string, Gender> = { male: 'male', female: 'female' };

function toPerson(raw: FamilySearchPerson, links: ExternalLink[], partial: boolean, now: Date): ExternalPerson | null {
  const d = raw.display ?? {};
  const fullName = d.name ?? raw.names?.[0]?.nameForms?.[0]?.fullText;
  if (!fullName || !/^[A-Z0-9-]{4,12}$/i.test(raw.id)) return null;
  const parts = raw.names?.[0]?.nameForms?.[0]?.parts ?? [];
  const part = (type: string) => parts.filter((p) => p.type?.endsWith(`/${type}`)).map((p) => p.value).filter(Boolean).join(' ');
  const split = splitDisplayName(fullName);
  const birth = event(d.birthDate, d.birthPlace);
  const death = event(d.deathDate, d.deathPlace);
  const hasDeath = Boolean(death) || /^deceased$/i.test(d.deathDate ?? '');
  if (raw.living === true) return null;
  if (!hasDeath && raw.living !== false && (birth?.year ?? now.getFullYear()) > now.getFullYear() - FAMILYSEARCH_LIVING_YEARS) return null;
  return {
    id: `fs:${raw.id}`,
    source: 'familysearch',
    url: `https://www.familysearch.org/tree/person/details/${raw.id}`,
    given: part('Given') || split.given,
    surname: part('Surname') || split.surname,
    fullName,
    altNames: [],
    gender: GENDER[(d.gender ?? '').toLowerCase()] ?? 'unknown',
    birth,
    death,
    hasDeath: hasDeath || raw.living === false,
    parents: links,
    ...(partial ? { partial: true } : {}),
    spouses: [],
    children: [],
    facts: [],
  };
}

/**
 * Turn an ancestry response into linked people. Ascendancy numbers are
 * ahnentafel positions, so person n has father 2n and mother 2n+1.
 */
export function parseFamilySearchAncestry(persons: FamilySearchPerson[], generations: number, now = new Date()): ExternalPerson[] {
  const byNumber = new Map<number, FamilySearchPerson>();
  for (const p of persons) {
    const n = Number.parseInt(p.display?.ascendancyNumber ?? '', 10);
    if (Number.isInteger(n) && n > 0 && !byNumber.has(n)) byNumber.set(n, p);
  }
  const top = 2 ** generations;
  const out = new Map<string, ExternalPerson>();
  for (const [n, raw] of [...byNumber].sort((a, b) => a[0] - b[0])) {
    const links: ExternalLink[] = [];
    for (const [number, role] of [[2 * n, 'father'], [2 * n + 1, 'mother']] as const) {
      const parent = byNumber.get(number);
      if (parent && parent.living !== true) links.push({ id: `fs:${parent.id}`, role, strength: 'stated', name: parent.display?.name });
    }
    const person = toPerson(raw, links, n >= top, now);
    if (person && !out.has(person.id)) out.set(person.id, person);
  }
  return [...out.values()];
}

export interface FamilySearchFeed {
  entries?: { content?: { gedcomx?: { persons?: FamilySearchPerson[] } } }[];
}

export function parseFamilySearchSearch(feed: FamilySearchFeed, now = new Date()): ExternalPerson[] {
  return (feed.entries ?? [])
    .map((entry) => entry.content?.gedcomx?.persons?.[0])
    .map((raw) => (raw ? toPerson(raw, [], true, now) : null))
    .filter((p): p is ExternalPerson => p !== null);
}
