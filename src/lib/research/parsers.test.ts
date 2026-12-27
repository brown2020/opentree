import { describe, expect, it } from 'vitest';
import { parseArchiveRecord, personIn } from './archivesParse';
import { parseFamilySearchAncestry } from './familysearchParse';
import { lookupSchema } from './requests';
import { parseWikidataPerson, wikidataDate, type WikidataEntity } from './wikidataParse';

const item = (id: string) => ({ snaktype: 'value' as const, datavalue: { value: { id } } });
const time = (iso: string, precision: number) => ({ snaktype: 'value' as const, datavalue: { value: { time: `+${iso}T00:00:00Z`, precision } } });
const claim = (mainsnak: ReturnType<typeof item> | ReturnType<typeof time>, more = {}) => ({ mainsnak, rank: 'normal' as const, ...more });

describe('Wikidata', () => {
  const labels: Record<string, string> = { Q2: 'Asa Fennimore', Q3: 'Jabez Fennimore', Q9: 'Parish history', Q10: 'WikiTree' };
  const lookup = { label: (id: string) => labels[id], place: () => ({ name: 'Elmcroft', lat: 1, lon: 2 }) };
  const entity: WikidataEntity = {
    id: 'Q1', labels: { en: { value: 'Silas Fennimore' } },
    claims: {
      P31: [claim(item('Q5'))],
      P569: [claim(time('1801-05-03', 11))],
      P570: [claim(time('1870-00-00', 9))],
      P22: [claim(item('Q2'), { references: [{ snaks: { P248: [item('Q9')] } }] })],
      P25: [claim(item('Q3'), { references: [{ snaks: { P248: [item('Q10')] } }] })],
    },
  };
  it('reads dates, places, and what each family link cites', () => {
    const p = parseWikidataPerson(entity, lookup)!;
    expect(p).toMatchObject({ id: 'wd:Q1', given: 'Silas', surname: 'Fennimore', birth: { date: '3 MAY 1801', year: 1801 }, death: { date: '1870' }, hasDeath: true });
    expect(p.parents).toEqual([
      expect.objectContaining({ id: 'wd:Q2', role: 'father', strength: 'cited', basis: 'Parish history' }),
      // Another user-contributed tree is not an independent reference.
      expect.objectContaining({ id: 'wd:Q3', role: 'mother', strength: 'stated' }),
    ]);
  });
  it('never turns a century into a year', () => {
    expect(wikidataDate({ time: '+1700-00-00T00:00:00Z', precision: 7 })).toBeNull();
    expect(wikidataDate({ time: '-0044-03-15T00:00:00Z', precision: 11 })).toBeNull();
    expect(wikidataDate({ time: '+1620-00-00T00:00:00Z', precision: 8 })?.date).toBe('ABT 1620');
  });
});

describe('Open Archives', () => {
  it('reads people and roles from a marriage record', () => {
    const record = parseArchiveRecord({
      Person: [
        { '@pid': 'a', PersonName: { PersonNameFirstName: 'Teunis', PersonNamePrefixLastName: 'van', PersonNameLastName: 'Zomeren' }, Age: { PersonAgeLiteral: '25 jaar' } },
        { '@pid': 'b', PersonName: { PersonNameFirstName: 'Klaas', PersonNamePrefixLastName: 'van', PersonNameLastName: 'Zomeren' } },
      ],
      Event: { EventType: 'Huwelijk', EventDate: { Year: '1855', Month: '5', Day: '3' }, EventPlace: { Place: 'Dordrecht' } },
      RelationEP: [{ PersonKeyRef: 'a', RelationType: 'Bruidegom' }, { PersonKeyRef: 'b', RelationType: 'Vader van de bruidegom' }],
    }, { code: 'tst', identifier: 'x1', name: 'Test Archive' })!;
    expect(record).toMatchObject({ kind: 'marriage', date: '3 MAY 1855', place: 'Dordrecht' });
    expect(personIn(record, 'groom')).toMatchObject({ given: 'Teunis', surname: 'van Zomeren', birthDate: 'ABT 1830' });
    expect(personIn(record, 'groomFather')).toMatchObject({ given: 'Klaas', gender: 'male' });
  });
});

describe('FamilySearch', () => {
  const p = (id: string, n: string, name: string, birthDate?: string, deathDate?: string, living = false) => ({ id, living, display: { name, gender: 'Male', ascendancyNumber: n, birthDate, deathDate } });
  it('links people by ascendancy number and drops the living', () => {
    const people = parseFamilySearchAncestry([p('AAAA-111', '1', 'Silas Fennimore', '3 May 1801', '1870'), p('BBBB-222', '2', 'Asa Fennimore', '1770', '1840'), p('CCCC-333', '3', 'Living Mother', undefined, undefined, true)], 1, new Date(2026, 0, 1));
    expect(people.map((x) => x.id)).toEqual(['fs:AAAA-111', 'fs:BBBB-222']);
    expect(people[0]).toMatchObject({ birth: { date: '3 MAY 1801', year: 1801 }, parents: [{ id: 'fs:BBBB-222', role: 'father' }] });
    expect(people[0].partial).toBeUndefined();
    expect(people[1].partial).toBe(true);
  });
});

describe('lookup requests', () => {
  it('accepts only known identifiers', () => {
    expect(lookupSchema.safeParse({ op: 'people', ids: ['wd:Q42', 'fs:KWZJ-9XX'] }).success).toBe(true);
    for (const id of ['wd:Q42|Q43', 'http://169.254.169.254', 'fs:../x', 'Q42']) expect(lookupSchema.safeParse({ op: 'people', ids: [id] }).success).toBe(false);
    expect(lookupSchema.safeParse({ op: 'fetch', url: 'https://example.com' }).success).toBe(false);
  });
});
