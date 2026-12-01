import { describe, expect, it } from 'vitest';
import { parseGedcomDocument } from '@/lib/gedcom/parser';
import { buildImportPlan } from '@/lib/gedcom/importPlan';
import { planToRecords } from '@/lib/gedcom/testRecords';
import { buildFamilyIndex } from './familyIndex';
import { explainPath, findRelationshipPath } from './relationshipPath';

//   GF + GM
//    ├── Dad + Mom ──> Me
//    └── Uncle ──> Cousin
//   Me + Wife;  WifeDad ──> Wife;  Stranger
const GED = [
  ['GF', 'M'], ['GM', 'F'], ['Dad', 'M'], ['Mom', 'F'], ['Uncle', 'M'], ['Me', 'M'], ['Cousin', 'F'],
  ['Wife', 'F'], ['WifeDad', 'M'], ['Stranger', 'M'],
].map(([n, s]) => `0 @${n}@ INDI\n1 NAME ${n} /X/\n1 SEX ${s}`).concat([
  '0 @F1@ FAM\n1 HUSB @GF@\n1 WIFE @GM@\n1 CHIL @Dad@\n1 CHIL @Uncle@',
  '0 @F2@ FAM\n1 HUSB @Dad@\n1 WIFE @Mom@\n1 CHIL @Me@',
  '0 @F3@ FAM\n1 HUSB @Uncle@\n1 CHIL @Cousin@',
  '0 @F4@ FAM\n1 HUSB @Me@\n1 WIFE @Wife@',
  '0 @F5@ FAM\n1 HUSB @WifeDad@\n1 CHIL @Wife@',
  '0 TRLR',
]).join('\n');

const { persons, relationships } = planToRecords(buildImportPlan(parseGedcomDocument(GED)));
const index = buildFamilyIndex(persons, relationships);
const ids = (a: string, b: string) => findRelationshipPath(index, a, b)?.map((s) => s.personId) ?? null;

describe('findRelationshipPath', () => {
  it('goes up to the closest common ancestor and back down', () => {
    expect(ids('Me', 'Cousin')).toEqual(['Me', 'Dad', 'GF', 'Uncle', 'Cousin']);
    expect(findRelationshipPath(index, 'Me', 'Cousin')!.map((s) => s.edge)).toEqual([null, 'parent', 'parent', 'child', 'child']);
  });

  it('handles direct lines in both directions', () => {
    expect(ids('Me', 'GM')).toEqual(['Me', 'Dad', 'GM']);
    expect(ids('GM', 'Me')).toEqual(['GM', 'Dad', 'Me']);
  });

  it('falls back to marriage links for in-laws', () => {
    expect(ids('Cousin', 'WifeDad')).toEqual(['Cousin', 'Uncle', 'GF', 'Dad', 'Me', 'Wife', 'WifeDad']);
    expect(findRelationshipPath(index, 'Me', 'Wife')!.map((s) => s.edge)).toEqual([null, 'spouse']);
  });

  it('returns null for unconnected people and a single step for self', () => {
    expect(ids('Me', 'Stranger')).toBeNull();
    expect(ids('Me', 'Me')).toEqual(['Me']);
    expect(ids('Me', 'nobody')).toBeNull();
  });

  it('explains each step in plain English', () => {
    const steps = findRelationshipPath(index, 'Me', 'Cousin')!;
    expect(explainPath(steps, index.byId)).toEqual([
      'Me X’s father is Dad X.',
      'Dad X’s father is GF X.',
      'GF X’s son is Uncle X.',
      'Uncle X’s daughter is Cousin X.',
    ]);
  });
});
