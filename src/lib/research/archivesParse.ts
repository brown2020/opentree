import type { Gender } from '@/lib/types';
import type { ArchiveRecord, RecordPerson } from './types';

/**
 * Open Archives (openarchieven.nl) serves records in the A2A model: a list of
 * people, one event, and relations tying each person to the event by a Dutch
 * role name. JSON output collapses single-item lists to an object.
 */
type OneOrMany<T> = T | T[] | undefined;
const list = <T,>(value: OneOrMany<T>): T[] => (value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]);

interface A2ADate { Year?: string; Month?: string; Day?: string }
interface A2APerson {
  '@pid': string;
  PersonName?: OneOrMany<{ PersonNameFirstName?: string; PersonNamePatronym?: string; PersonNamePrefixLastName?: string; PersonNameLastName?: string; PersonNameLiteral?: string }>;
  Gender?: string;
  Age?: { PersonAgeLiteral?: string; PersonAgeYears?: string };
  BirthDate?: A2ADate;
  BirthPlace?: { Place?: string };
  Profession?: OneOrMany<string>;
}
export interface A2ARecord {
  Person?: OneOrMany<A2APerson>;
  Event?: OneOrMany<{ EventType?: string; EventDate?: A2ADate; EventPlace?: { Place?: string } }>;
  RelationEP?: OneOrMany<{ PersonKeyRef: string; RelationType?: string }>;
  Source?: {
    SourceType?: string;
    SourcePlace?: { Place?: string };
    SourceDate?: A2ADate;
    SourceReference?: { Place?: string; InstitutionName?: string; Archive?: string; Collection?: string; Book?: string; RegistryNumber?: string; DocumentNumber?: string };
    SourceAvailableScans?: { Scan?: OneOrMany<{ UriViewer?: string }> };
    SourceDigitalOriginal?: string;
  };
}

const ROLES: Record<string, RecordPerson['role']> = {
  bruidegom: 'groom', bruid: 'bride',
  'vader van de bruidegom': 'groomFather', 'moeder van de bruidegom': 'groomMother',
  'vader van de bruid': 'brideFather', 'moeder van de bruid': 'brideMother',
  kind: 'child', dopeling: 'child', vader: 'father', moeder: 'mother', overledene: 'deceased', partner: 'partner',
};

const KINDS: Record<string, ArchiveRecord['kind']> = {
  huwelijk: 'marriage', trouwen: 'marriage', ondertrouw: 'marriage', geboorte: 'birth', doop: 'birth', overlijden: 'death', begraven: 'death',
};

const KIND_LABEL: Record<ArchiveRecord['kind'], string> = { marriage: 'marriage', birth: 'birth', death: 'death', other: 'record' };

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function gedcomDate(date: A2ADate | undefined): { date?: string; year?: number } {
  const year = Number(date?.Year);
  if (!Number.isInteger(year) || year < 1500 || year > 2100) return {};
  const month = Number(date?.Month);
  const day = Number(date?.Day);
  if (month >= 1 && month <= 12) return { date: `${day >= 1 && day <= 31 ? `${day} ` : ''}${MONTHS[month - 1]} ${year}`, year };
  return { date: String(year), year };
}

const roleGender: Partial<Record<RecordPerson['role'], Gender>> = {
  groom: 'male', groomFather: 'male', brideFather: 'male', father: 'male', bride: 'female', groomMother: 'female', brideMother: 'female', mother: 'female',
};

export function parseArchiveRecord(raw: A2ARecord, archive: { code: string; identifier: string; name: string }): ArchiveRecord | null {
  const event = list(raw.Event)[0];
  const when = gedcomDate(event?.EventDate ?? raw.Source?.SourceDate);
  const kind = KINDS[(event?.EventType ?? '').toLowerCase()] ?? 'other';
  const roles = new Map(list(raw.RelationEP).map((r) => [r.PersonKeyRef, ROLES[(r.RelationType ?? '').toLowerCase()] ?? 'other']));

  const people: RecordPerson[] = [];
  for (const person of list(raw.Person)) {
    const role = roles.get(person['@pid']) ?? 'other';
    const name = list(person.PersonName)[0];
    const given = [name?.PersonNameFirstName, name?.PersonNamePatronym].filter(Boolean).join(' ').trim();
    const surname = [name?.PersonNamePrefixLastName, name?.PersonNameLastName].filter(Boolean).join(' ').trim();
    if (!given && !surname) continue;
    const born = gedcomDate(person.BirthDate);
    const age = Number(/\d{1,3}/.exec(person.Age?.PersonAgeYears ?? person.Age?.PersonAgeLiteral ?? '')?.[0]);
    const inYears = !/maand|dag|week|month|day/i.test(person.Age?.PersonAgeLiteral ?? '');
    const fromAge = !born.year && when.year && Number.isInteger(age) && inYears && age > 0 && age < 110 ? when.year - age : undefined;
    const profession = list(person.Profession)[0];
    people.push({
      role,
      given,
      surname,
      gender: roleGender[role] ?? (/^man$/i.test(person.Gender ?? '') ? 'male' : /^vrouw$/i.test(person.Gender ?? '') ? 'female' : 'unknown'),
      birthDate: born.date ?? (role === 'child' && kind === 'birth' ? when.date : fromAge ? `ABT ${fromAge}` : undefined),
      birthYear: born.year ?? (role === 'child' && kind === 'birth' ? when.year : fromAge),
      birthPlace: person.BirthPlace?.Place || (role === 'child' && kind === 'birth' ? event?.EventPlace?.Place : undefined),
      occupation: typeof profession === 'string' && profession.length <= 100 ? profession : undefined,
    });
  }
  if (people.length === 0) return null;

  const ref = raw.Source?.SourceReference;
  const place = event?.EventPlace?.Place ?? raw.Source?.SourcePlace?.Place;
  const reference = [
    ref?.Book,
    place && !ref?.Book?.includes(place) ? place : undefined,
    ref?.DocumentNumber ? `record ${ref.DocumentNumber}` : undefined,
    ref?.Archive ? `archive ${ref.Archive}` : undefined,
    ref?.RegistryNumber ? `inventory ${ref.RegistryNumber}` : undefined,
  ].filter(Boolean).join(', ');
  const scan = list(raw.Source?.SourceAvailableScans?.Scan)[0]?.UriViewer ?? raw.Source?.SourceDigitalOriginal;

  return {
    id: `${archive.code}:${archive.identifier}`,
    url: `https://www.openarchieven.nl/${archive.code}:${archive.identifier}/en`,
    kind,
    ...when,
    place,
    archive: ref?.InstitutionName ?? archive.name,
    reference: reference || `${KIND_LABEL[kind]} record`,
    sourceType: raw.Source?.SourceType ?? '',
    scanUrl: scan && /^https?:\/\//.test(scan) ? scan : undefined,
    people,
  };
}

export const personIn = (record: ArchiveRecord, role: RecordPerson['role']) => record.people.find((p) => p.role === role);
