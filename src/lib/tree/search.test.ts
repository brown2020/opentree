import { describe, expect, it } from 'vitest';
import { generateSyntheticGedcom } from '@/lib/gedcom/synthetic';
import { parseGedcomDocument } from '@/lib/gedcom/parser';
import { buildImportPlan } from '@/lib/gedcom/importPlan';
import { planToRecords } from '@/lib/gedcom/testRecords';
import { placeIndex, prepareSearch, searchPeople, soundex, surnameIndex } from './search';

const { persons } = planToRecords(
  buildImportPlan(
    parseGedcomDocument(generateSyntheticGedcom({ people: 3050, seed: 42, currentYear: 2026 }).text),
    new Date(2026, 10, 29)
  )
);
const prepared = prepareSearch(persons);

describe('soundex', () => {
  it('matches the standard examples', () => {
    expect(soundex('Robert')).toBe('R163');
    expect(soundex('Rupert')).toBe('R163');
    expect(soundex('Ashcraft')).toBe('A261');
    expect(soundex('Tymczak')).toBe('T522');
    expect(soundex('Smith')).toBe(soundex('Smyth'));
  });
});

describe('searchPeople over 3,000+ people', () => {
  it('finds people by name prefix across given and surnames quickly', () => {
    const started = performance.now();
    const results = searchPeople(prepared, { name: 'john brow' });
    expect(performance.now() - started).toBeLessThan(50);
    expect(results.length).toBeGreaterThan(0);
    for (const p of results) {
      const all = `${p.firstName} ${p.middleName ?? ''} ${p.lastName} ${(p.altNames ?? []).join(' ')}`.toLowerCase();
      expect(all).toContain('john');
      expect(all).toContain('brow');
    }
  });

  it('filters by birth range, place, and status', () => {
    const results = searchPeople(prepared, { birthFrom: 1850, birthTo: 1860, place: 'massachusetts', status: 'deceased' });
    expect(results.length).toBeGreaterThan(0);
    for (const p of results) {
      const year = p.birthDate!.toDate().getFullYear();
      expect(year).toBeGreaterThanOrEqual(1850);
      expect(year).toBeLessThanOrEqual(1860);
      expect([p.birthPlace, p.deathPlace, ...(p.places ?? [])].join('|').toLowerCase()).toContain('massachusetts');
    }
    const living = searchPeople(prepared, { status: 'living' });
    expect(living.every((p) => p.isLiving)).toBe(true);
  });

  it('supports sounds-like surname matching', () => {
    const exact = searchPeople(prepared, { name: 'Muller' });
    const fuzzy = searchPeople(prepared, { name: 'Muller', soundsLike: true });
    expect(exact.length).toBe(0);
    expect(fuzzy.some((p) => p.lastName === 'Miller')).toBe(true);
  });

  it('builds surname and place indexes', () => {
    const surnames = surnameIndex(persons);
    const brown = surnames.find((s) => s.surname === 'Brown');
    expect(brown?.count).toBe(searchPeople(prepared, { surname: 'Brown' }).length);
    expect(brown?.earliest).toBeLessThan(1800);

    const regions = placeIndex(persons);
    expect(regions[0].region).toBe('USA');
    expect(regions.some((r) => r.region === 'Ireland')).toBe(true);
  });
});
