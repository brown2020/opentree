import type { Person } from '@/lib/types';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGedcomDocument } from '@/lib/gedcom/parser';
import { buildImportPlan } from '@/lib/gedcom/importPlan';
import { planToRecords } from '@/lib/gedcom/testRecords';
import { distanceKm, locatePlace, parseGazetteer } from '@/lib/geo/places';
import { buildFamilyIndex } from './familyIndex';
import { buildFamilyMap, shortPlace, sidesOf } from './familyMap';

const gaz = parseGazetteer(readFileSync('public/geo/gazetteer.txt', 'utf8'));
const near = (place: string, lat: number, lon: number, km = 40) => {
  const found = locatePlace(gaz, place);
  expect(found, place).not.toBeNull();
  expect(distanceKm(found!.point, [lat, lon]), place).toBeLessThan(km);
  return found!.precision;
};

describe('locatePlace', () => {
  it('finds towns, counties, states, and countries at the precision given', () => {
    expect(near('Duxbury, Plymouth, Massachusetts, USA', 42.04, -70.67)).toBe('town');
    expect(near('Portland, Maine', 43.66, -70.26)).toBe('town');
    expect(near('Plymouth County, Massachusetts, United States', 41.95, -70.8)).toBe('area');
    expect(near('Cork, Ireland', 51.9, -8.5)).toBe('town');
    expect(near('Scrooby, Nottinghamshire, England', 53.1, -1)).toBe('area');
    expect(near('Leiden, Dutch Republic', 52.16, 4.49)).toBe('town');
    expect(near('England', 52.6, -1.5)).toBe('country');
  });

  it('understands colonies and states that no longer exist', () => {
    near('Plymouth, Plymouth Colony', 41.96, -70.7);
    near('Boston, Massachusetts Bay Colony', 42.36, -71.06);
    near('Jamestown, Colony of Virginia', 37.5, -78, 300);
    near('Bavaria', 48.9, 11.4, 100);
  });

  it('chooses the state, not the country, for Georgia, and gives up on nonsense', () => {
    near('Savannah, Georgia', 32.08, -81.09);
    near('Tbilisi, Georgia', 32.7, -83.5, 300);
    for (const place of ['', 'at sea', 'unknown', 'Smallville, Nowhere']) expect(locatePlace(gaz, place)).toBeNull();
  });
});

const person = (id: string, sex: string, year: number | null, place: string) =>
  `0 @${id}@ INDI\n1 NAME ${id} /X/\n1 SEX ${sex}\n1 BIRT\n${year ? `2 DATE ${year}\n` : ''}2 PLAC ${place}\n1 DEAT Y`;
const { persons, relationships } = planToRecords(buildImportPlan(parseGedcomDocument([
  person('Me', 'M', 1850, 'Chicago, Cook, Illinois, USA'), person('Dad', 'M', 1820, 'Columbus, Ohio, USA'), person('Mom', 'F', 1822, 'Chicago, Illinois, USA'),
  person('GF', 'M', null, 'Cork, Ireland'), person('GM', 'F', 1792, 'Ireland'), person('Sib', 'F', 1824, 'Columbus, Ohio, USA'), person('MF', 'M', 1790, 'Atlantis'),
  '0 @F1@ FAM\n1 HUSB @Dad@\n1 WIFE @Mom@\n1 CHIL @Me@',
  '0 @F2@ FAM\n1 HUSB @GF@\n1 WIFE @GM@\n1 CHIL @Dad@\n1 CHIL @Sib@',
  '0 @F3@ FAM\n1 HUSB @MF@\n1 CHIL @Mom@',
  '0 TRLR',
].join('\n'))));
const index = buildFamilyIndex(persons, relationships);

describe('buildFamilyMap', () => {
  it('draws moves between generations, once per pair of places', () => {
    const map = buildFamilyMap(index, 'Me', 'line', (p) => locatePlace(gaz, p));
    expect(map.journeys.map((j) => [shortPlace(j.from.place), shortPlace(j.to.place), j.year, j.side])).toEqual([
      ['Cork, Ireland', 'Columbus, Ohio', 1820, 0],
      ['Ireland', 'Columbus, Ohio', 1820, 1],
      ['Columbus, Ohio', 'Chicago, Illinois', 1850, 0],
    ]);
    expect(map.unplaced).toEqual(['Atlantis']);
    expect(map.placed).toBe(5);
    // GF has no year, so his child's is used to estimate one.
    expect([map.firstYear, map.lastYear]).toEqual([1790, 1850]);
  });

  it('adds relatives outside the direct line on request', () => {
    const map = buildFamilyMap(index, 'Me', 'everyone', (p) => locatePlace(gaz, p));
    expect(map.placed).toBe(6);
    expect(map.journeys[0].steps.map((s) => s.id).sort()).toEqual(['Dad', 'Sib']);
  });

  it('uses death places, and reaches past parents whose birthplace is unknown', () => {
    const at = (person: Person) => (p: Person) => (p.id === person.id ? person : p);
    const dad = { ...index.byId.get('Dad')!, birthPlace: '', deathPlace: 'Denver, Colorado, USA', deathDateText: '1880' };
    const gf = { ...index.byId.get('GF')!, deathPlace: 'Boston, Massachusetts, USA', deathDateText: '1830' };
    const map = buildFamilyMap(buildFamilyIndex(persons.map(at(dad)).map(at(gf)), relationships), 'Me', 'line', (p) => locatePlace(gaz, p));
    // Dad has no birthplace, so nothing says where he set out from.
    expect(map.journeys.map((j) => [shortPlace(j.from.place), shortPlace(j.to.place), j.year, j.steps[0]])).toEqual([
      ['Cork, Ireland', 'Boston, Massachusetts', 1830, { kind: 'life', id: 'GF', year: 1830 }],
      ['Cork, Ireland', 'Chicago, Illinois', 1850, { kind: 'birth', ancestorId: 'GF', generations: 2, id: 'Me', year: 1850 }],
      ['Ireland', 'Chicago, Illinois', 1850, { kind: 'birth', ancestorId: 'GM', generations: 2, id: 'Me', year: 1850 }],
    ]);
  });

  it('knows which grandparent each ancestor belongs to', () => {
    expect(Object.fromEntries(sidesOf(index, 'Me'))).toEqual({ Me: null, Dad: 0, Mom: 2, GF: 0, GM: 1, MF: 2 });
  });
});
