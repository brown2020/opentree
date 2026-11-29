import { describe, expect, it } from 'vitest';
import { parseGedcomDocument } from '@/lib/gedcom/parser';
import { buildImportPlan } from '@/lib/gedcom/importPlan';
import { planToRecords } from '@/lib/gedcom/testRecords';
import { bloodLabel, describeRelationship } from './relationshipCalculator';

// Three generations below a founding couple, plus a half-sibling and in-laws.
//   GF + GM
//    ├── Dad + Mom ──> Me, Sis          Dad + Ex ──> Half
//    └── Uncle + Aunt ──> Cousin ──> CousinKid
//   Me + Wife ──> Son;  Wife's parent: WifeDad
const GED = [
  ['GF', 'M'], ['GM', 'F'], ['Dad', 'M'], ['Mom', 'F'], ['Ex', 'F'], ['Uncle', 'M'], ['Aunt', 'F'],
  ['Me', 'M'], ['Sis', 'F'], ['Half', 'M'], ['Cousin', 'F'], ['CousinKid', 'M'], ['Wife', 'F'],
  ['Son', 'M'], ['WifeDad', 'M'], ['Stranger', 'M'],
].map(([n, s]) => `0 @${n}@ INDI\n1 NAME ${n} /X/\n1 SEX ${s}`).concat([
  '0 @F1@ FAM\n1 HUSB @GF@\n1 WIFE @GM@\n1 CHIL @Dad@\n1 CHIL @Uncle@',
  '0 @F2@ FAM\n1 HUSB @Dad@\n1 WIFE @Mom@\n1 CHIL @Me@\n1 CHIL @Sis@',
  '0 @F3@ FAM\n1 HUSB @Dad@\n1 WIFE @Ex@\n1 CHIL @Half@',
  '0 @F4@ FAM\n1 HUSB @Uncle@\n1 WIFE @Aunt@\n1 CHIL @Cousin@',
  '0 @F5@ FAM\n1 WIFE @Cousin@\n1 CHIL @CousinKid@',
  '0 @F6@ FAM\n1 HUSB @Me@\n1 WIFE @Wife@\n1 CHIL @Son@',
  '0 @F7@ FAM\n1 HUSB @WifeDad@\n1 CHIL @Wife@',
  '0 TRLR',
]).join('\n');

const { persons, relationships } = planToRecords(buildImportPlan(parseGedcomDocument(GED)));
const rel = (a: string, b: string) => describeRelationship(a, b, persons, relationships).label;

describe('describeRelationship', () => {
  it('names direct lines with gender', () => {
    expect(rel('Dad', 'Me')).toBe('Father');
    expect(rel('Me', 'Dad')).toBe('Son');
    expect(rel('GM', 'Me')).toBe('Grandmother');
    expect(rel('GF', 'Son')).toBe('Great-grandfather');
    expect(rel('Son', 'GF')).toBe('Great-grandson');
  });

  it('names siblings, half-siblings, uncles, nephews, and cousins', () => {
    expect(rel('Sis', 'Me')).toBe('Sister');
    expect(rel('Half', 'Me')).toBe('Half-brother');
    expect(rel('Uncle', 'Me')).toBe('Uncle');
    expect(rel('Me', 'Uncle')).toBe('Nephew');
    expect(rel('Cousin', 'Me')).toBe('1st cousin');
    expect(rel('CousinKid', 'Me')).toBe('1st cousin 1x removed');
    expect(rel('Son', 'Cousin')).toBe('1st cousin 1x removed');
    expect(describeRelationship('Cousin', 'Me', persons, relationships).commonAncestorIds.sort()).toEqual(['GF', 'GM']);
  });

  it('names spouses and in-laws', () => {
    expect(rel('Wife', 'Me')).toBe('Wife');
    expect(rel('WifeDad', 'Me')).toBe('Father-in-law');
    expect(rel('Me', 'WifeDad')).toBe('Son-in-law');
    expect(rel('Aunt', 'Me')).toBe('Aunt by marriage');
    expect(rel('Mom', 'Half')).toBe('Stepmother');
    expect(rel('Wife', 'Sis')).toBe('Sister-in-law');
  });

  it('reports unrelated people', () => {
    expect(rel('Stranger', 'Me')).toBe('Not related');
    expect(rel('Me', 'Me')).toBe('Same person');
  });

  it('formats distant labels', () => {
    expect(bloodLabel(0, 5, 'female', false)).toBe('3rd great-grandmother');
    expect(bloodLabel(1, 4, 'male', false)).toBe('2nd great-uncle');
    expect(bloodLabel(4, 6, 'unknown', false)).toBe('3rd cousin 2x removed');
    expect(bloodLabel(3, 3, 'male', true)).toBe('Half 2nd cousin');
  });
});
