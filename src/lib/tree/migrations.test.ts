import { describe, expect, it } from 'vitest';
import { parseGedcomDocument } from '@/lib/gedcom/parser';
import { buildImportPlan } from '@/lib/gedcom/importPlan';
import { planToRecords } from '@/lib/gedcom/testRecords';
import { generateSyntheticGedcom } from '@/lib/gedcom/synthetic';
import { buildFamilyIndex } from './familyIndex';
import { ancestralJourney, birthsByDecade, migrationRoutes, placeParts } from './migrations';

const person = (id: string, sex: string, year: number, place: string) =>
  `0 @${id}@ INDI\n1 NAME ${id} /X/\n1 SEX ${sex}\n1 BIRT\n2 DATE ${year}\n2 PLAC ${place}\n1 DEAT\n2 DATE ${year + 70}`;

const GED = [
  person('Me', 'M', 1950, 'Chicago, Cook, Illinois, USA'),
  person('Dad', 'M', 1920, 'Columbus, Franklin, Ohio, USA'),
  person('Mom', 'F', 1922, 'Chicago, Cook, Illinois, USA'),
  person('GF', 'M', 1880, 'Cork, County Cork, Ireland'),
  person('GM', 'F', 1882, 'Galway, County Galway, Ireland'),
  person('Sib', 'F', 1924, 'Columbus, Ohio, United States'),
  '0 @F1@ FAM\n1 HUSB @Dad@\n1 WIFE @Mom@\n1 CHIL @Me@',
  '0 @F2@ FAM\n1 HUSB @GF@\n1 WIFE @GM@\n1 CHIL @Dad@\n1 CHIL @Sib@',
  '0 TRLR',
].join('\n');

const { persons, relationships } = planToRecords(buildImportPlan(parseGedcomDocument(GED)));
const index = buildFamilyIndex(persons, relationships);

describe('placeParts', () => {
  it('finds country and region, normalizing aliases and bare US states', () => {
    expect(placeParts('Lowell, Middlesex, Massachusetts, USA')).toEqual({ country: 'USA', region: 'Massachusetts' });
    expect(placeParts('Columbus, Ohio, United States')).toEqual({ country: 'USA', region: 'Ohio' });
    expect(placeParts('Springfield, Illinois')).toEqual({ country: 'USA', region: 'Illinois' });
    expect(placeParts('Ireland')).toEqual({ country: 'Ireland', region: null });
    expect(placeParts('  ')).toBeNull();
  });
});

describe('ancestralJourney', () => {
  it('lists birth countries by generation and border crossings on the direct line', () => {
    const journey = ancestralJourney(index, 'Me');
    expect(journey.generations.map((g) => g.countries)).toEqual([
      [{ country: 'USA', count: 1 }],
      [{ country: 'USA', count: 2 }],
      [{ country: 'Ireland', count: 2 }],
    ]);
    expect(journey.generations[2]).toMatchObject({ firstYear: 1880, lastYear: 1882 });
    expect(journey.moves.map((m) => [m.from, m.to, m.year, m.parentId])).toEqual([
      ['Ireland', 'USA', 1920, 'GF'],
      ['Ireland', 'USA', 1920, 'GM'],
    ]);
  });
});

describe('migrationRoutes', () => {
  it('counts each child once per origin and uses regions within a country', () => {
    const routes = migrationRoutes(persons, index);
    const byKey = Object.fromEntries(routes.map((r) => [`${r.from} → ${r.to}`, r]));
    expect(byKey['Ireland → USA']).toMatchObject({ count: 2, firstYear: 1920, lastYear: 1924, scope: 'country' });
    expect(byKey['Ohio, USA → Illinois, USA']).toMatchObject({ count: 1, scope: 'region' });
    expect(routes[0].from).toBe('Ireland');
  });
});

describe('birthsByDecade', () => {
  it('buckets births by decade and country', () => {
    const d = birthsByDecade(persons, 1);
    expect(d.decades[0]).toBe(1880);
    expect(d.decades.at(-1)).toBe(1950);
    expect(d.series.map((s) => s.country)).toEqual(['USA', 'Other']);
    expect(d.series[1].counts[0]).toBe(2);
    expect(d.max).toBe(3);
  });

  it('handles a 3,000-person tree quickly', () => {
    const big = planToRecords(buildImportPlan(parseGedcomDocument(generateSyntheticGedcom({ people: 3050, seed: 3 }).text)));
    const bigIndex = buildFamilyIndex(big.persons, big.relationships);
    const t0 = performance.now();
    const routes = migrationRoutes(big.persons, bigIndex);
    birthsByDecade(big.persons);
    expect(performance.now() - t0).toBeLessThan(300);
    expect(routes.length).toBeGreaterThan(0);
  });
});
