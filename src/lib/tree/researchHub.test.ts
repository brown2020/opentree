import { describe, expect, it } from 'vitest';
import { parseGedcomDocument } from '@/lib/gedcom/parser';
import { buildImportPlan } from '@/lib/gedcom/importPlan';
import { planToRecords } from '@/lib/gedcom/testRecords';
import { buildFamilyIndex } from './familyIndex';
import { issueKey, recordSuggestions, researchHints, treeHealth } from './researchHub';

const NOW = new Date(2026, 10, 30);

// Me (living) ← Dad (complete record) + Mom (no birthplace, no parents)
// Dad ← GF (born 1880, no death, no parents); Loner is unconnected.
const GED = [
  '0 @Me@ INDI\n1 NAME Me /Brown/\n1 SEX M\n1 BIRT\n2 DATE 1980\n2 PLAC Boston, Suffolk, Massachusetts, USA',
  '0 @Dad@ INDI\n1 NAME Dad /Brown/\n1 SEX M\n1 BIRT\n2 DATE 1910\n2 PLAC Lowell, Middlesex, Massachusetts, USA\n1 DEAT\n2 DATE 1990',
  '0 @Mom@ INDI\n1 NAME Mom /Kelly/\n1 SEX F\n1 BIRT\n2 DATE 1912\n1 DEAT\n2 DATE 2000',
  '0 @GF@ INDI\n1 NAME George /Brown/\n1 SEX M\n1 BIRT\n2 DATE 1880\n2 PLAC Cork, County Cork, Ireland\n1 RESI\n2 PLAC Boston, Massachusetts, USA',
  '0 @Loner@ INDI\n1 NAME Loner /Smith/\n1 SEX M',
  '0 @F1@ FAM\n1 HUSB @Dad@\n1 WIFE @Mom@\n1 CHIL @Me@',
  '0 @F2@ FAM\n1 HUSB @GF@\n1 CHIL @Dad@',
  '0 TRLR',
].join('\n');

const { persons, relationships } = planToRecords(buildImportPlan(parseGedcomDocument(GED), NOW));
const index = buildFamilyIndex(persons, relationships);

describe('treeHealth', () => {
  it('measures completeness and finds isolated people', () => {
    const health = treeHealth(persons, index, 'Me', NOW);
    const m = Object.fromEntries(health.metrics.map((x) => [x.key, [x.have, x.of]]));
    expect(m.birthDate).toEqual([4, 5]);
    expect(m.birthPlace).toEqual([3, 5]);
    expect(m.deathRecord).toEqual([2, 3]); // Dad, Mom, and George were born over 110 years ago
    expect(m.parents).toEqual([1, 5]);
    expect(m.connected).toEqual([4, 5]);
    expect(health.isolatedIds).toEqual(['Loner']);
    expect(health.score).toBeGreaterThan(0);
    expect(health.score).toBeLessThan(100);
  });
});

describe('researchHints', () => {
  it('lists direct-line gaps closest first and skips living people', () => {
    const hints = researchHints(index, 'Me', 10, NOW);
    expect(hints.map((h) => [h.personId, h.title, h.kinds])).toEqual([
      ['Dad', 'Father', ['missing-mother']],
      ['Mom', 'Mother', ['missing-father', 'missing-mother', 'missing-birth-place']],
      ['GF', 'Grandfather', ['missing-father', 'missing-mother', 'missing-death']],
    ]);
  });

  it('suggests record types from dates and places', () => {
    const george = index.byId.get('GF')!;
    const tips = recordSuggestions(george, ['missing-father', 'missing-death']);
    expect(tips[0]).toMatch(/US census 1880, 1900, 1910/);
    expect(tips.some((t) => /passenger list/i.test(t))).toBe(true);
    expect(tips.some((t) => /gravestone/i.test(t))).toBe(true);
  });

  it('returns nothing without a home person', () => {
    expect(researchHints(index, null)).toEqual([]);
  });
});

describe('issueKey', () => {
  it('is independent of person order', () => {
    expect(issueKey({ kind: 'possible-duplicate', personIds: ['b', 'a'] })).toBe(issueKey({ kind: 'possible-duplicate', personIds: ['a', 'b'] }));
  });
});
