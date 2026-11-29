import { describe, it, expect } from 'vitest';
import { formatGedcomPersonName, parseGedcomForImport } from './gedcomImport';

const minimalGedcom = `0 HEAD
1 SOUR OpenTree
0 @I1@ INDI
1 NAME John /Smith/
1 SEX M
0 @I2@ INDI
1 NAME Jane /Smith/
1 SEX F
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
0 TRLR`;

describe('formatGedcomPersonName', () => {
  it('joins first and last name', () => {
    expect(formatGedcomPersonName({ firstName: 'John', lastName: 'Smith' })).toBe('John Smith');
  });

  it('falls back to Unknown', () => {
    expect(formatGedcomPersonName({ firstName: '', lastName: '' })).toBe('Unknown');
  });
});

describe('parseGedcomForImport', () => {
  it('returns a plan and summary for valid GEDCOM', () => {
    const result = parseGedcomForImport(minimalGedcom);
    expect(result.plan.persons).toHaveLength(2);
    expect(result.summary.personCount).toBe(2);
    expect(result.summary.familyCount).toBe(1);
    expect(result.summary.stats.spouseLinks).toBe(1);
    expect(result.summary.sampleNames).toEqual(['John Smith', 'Jane Smith']);
    expect(result.summary.writes).toBe(7);
  });

  it('throws on empty content', () => {
    expect(() => parseGedcomForImport('   ')).toThrow('The selected file is empty.');
  });

  it('throws when content is not GEDCOM', () => {
    expect(() => parseGedcomForImport('hello world')).toThrow(
      'This does not appear to be a valid GEDCOM file.'
    );
  });

  it('throws when no people are present', () => {
    expect(() => parseGedcomForImport('0 HEAD\n1 SOUR Test\n0 TRLR')).toThrow(
      'No people were found in this GEDCOM file.'
    );
  });
});
