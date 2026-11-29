import { describe, expect, it } from 'vitest';
import { parseGedcomDocument } from '@/lib/gedcom/parser';
import { buildImportPlan } from '@/lib/gedcom/importPlan';
import { planToRecords } from '@/lib/gedcom/testRecords';
import { generateSyntheticGedcom } from '@/lib/gedcom/synthetic';
import { checkTree } from './treeChecker';

const NOW = new Date(2026, 10, 29);

function check(lines: string[]) {
  const { persons, relationships } = planToRecords(buildImportPlan(parseGedcomDocument(lines.join('\n')), NOW));
  return checkTree(persons, relationships, NOW);
}

const kinds = (issues: ReturnType<typeof checkTree>) => issues.map((i) => i.kind).sort();

describe('checkTree', () => {
  it('flags death before birth and implausible lifespans', () => {
    expect(kinds(check(['0 @I1@ INDI', '1 NAME A /B/', '1 BIRT', '2 DATE 1900', '1 DEAT', '2 DATE 1890']))).toEqual(['death-before-birth']);
    expect(kinds(check(['0 @I1@ INDI', '1 NAME A /B/', '1 BIRT', '2 DATE 1700', '1 DEAT', '2 DATE 1840']))).toEqual(['lived-too-long']);
  });

  it('flags child born before parent, parents too young or old, and births after a parent died', () => {
    const family = (parentBirth: string, childBirth: string, motherDeath = '1950') => [
      '0 @I1@ INDI', '1 NAME Dad /B/', '1 SEX M', '1 BIRT', `2 DATE ${parentBirth}`, '1 DEAT', '2 DATE 1960',
      '0 @I2@ INDI', '1 NAME Mom /C/', '1 SEX F', '1 BIRT', `2 DATE ${parentBirth}`, '1 DEAT', `2 DATE ${motherDeath}`,
      '0 @I3@ INDI', '1 NAME Kid /B/', '1 BIRT', `2 DATE ${childBirth}`, '1 DEAT', '2 DATE 1990',
      '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@',
    ];
    expect(kinds(check(family('1900', '1890')))).toEqual(['child-born-before-parent', 'child-born-before-parent']);
    expect(kinds(check(family('1900', '1910')))).toEqual(['parent-too-young', 'parent-too-young']);
    expect(kinds(check(family('1880', '1940', '1960')))).toEqual(['parent-too-old']);
    expect(kinds(check(family('1900', '1930', '1925')))).toEqual(['born-after-mother-death']);
    expect(check(family('1900', '1930'))).toEqual([]);
  });

  it('gives approximate dates slack', () => {
    const lines = [
      '0 @I1@ INDI', '1 NAME Mom /C/', '1 SEX F', '1 BIRT', '2 DATE ABT 1900', '1 DEAT', '2 DATE 1960',
      '0 @I2@ INDI', '1 NAME Kid /B/', '1 BIRT', '2 DATE 1911', '1 DEAT', '2 DATE 1990',
      '0 @F1@ FAM', '1 WIFE @I1@', '1 CHIL @I2@',
    ];
    expect(check(lines)).toEqual([]);
  });

  it('ignores age checks for step and adoptive parents', () => {
    const lines = [
      '0 @I1@ INDI', '1 NAME Step /C/', '1 SEX M', '1 BIRT', '2 DATE 1905', '1 DEAT', '2 DATE 1960',
      '0 @I2@ INDI', '1 NAME Kid /B/', '1 BIRT', '2 DATE 1900', '1 DEAT', '2 DATE 1990', '1 FAMC @F1@', '2 PEDI adopted',
      '0 @F1@ FAM', '1 HUSB @I1@', '1 CHIL @I2@',
    ];
    expect(check(lines)).toEqual([]);
  });

  it('flags marriage before 14 and possible duplicates', () => {
    const lines = [
      '0 @I1@ INDI', '1 NAME John /Smith/', '1 SEX M', '1 BIRT', '2 DATE 1850', '1 DEAT', '2 DATE 1900',
      '0 @I2@ INDI', '1 NAME Mary /Jones/', '1 SEX F', '1 BIRT', '2 DATE 1860', '1 DEAT', '2 DATE 1910',
      '0 @I3@ INDI', '1 NAME John /Smyth/', '1 SEX M', '1 BIRT', '2 DATE ABT 1851', '1 DEAT', '2 DATE 1901',
      '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 MARR', '2 DATE 1872',
    ];
    const issues = check(lines);
    expect(kinds(issues)).toEqual(['marriage-before-14', 'possible-duplicate']);
    expect(issues.find((i) => i.kind === 'possible-duplicate')?.personIds.sort()).toEqual(['I1', 'I3']);
  });

  it('runs quickly on a 3,000-person tree', () => {
    const { persons, relationships } = planToRecords(
      buildImportPlan(parseGedcomDocument(generateSyntheticGedcom({ people: 3050, seed: 42, currentYear: 2026 }).text), NOW)
    );
    const started = performance.now();
    const issues = checkTree(persons, relationships, NOW);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(Array.isArray(issues)).toBe(true);
  });
});
