import { describe, expect, it } from 'vitest';
import {
  dateSortKey,
  dateYear,
  formatDateDisplay,
  formatGedcomDateValue,
  gedcomDateToJsDate,
  parseGedcomDate,
} from './date';

describe('parseGedcomDate', () => {
  it('parses exact dates at day, month, and year precision', () => {
    expect(parseGedcomDate('12 MAR 1850')).toMatchObject({
      qualifier: 'exact',
      start: { year: 1850, month: 3, day: 12 },
    });
    expect(parseGedcomDate('MAR 1850')?.start).toEqual({ year: 1850, month: 3 });
    expect(parseGedcomDate('1850')?.start).toEqual({ year: 1850 });
  });

  it('parses approximations and open ranges', () => {
    expect(parseGedcomDate('ABT 1850')).toMatchObject({ qualifier: 'about', start: { year: 1850 } });
    expect(parseGedcomDate('Abt. 1850')).toMatchObject({ qualifier: 'about' });
    expect(parseGedcomDate('CAL 1802')?.qualifier).toBe('calculated');
    expect(parseGedcomDate('EST 1790')?.qualifier).toBe('estimated');
    expect(parseGedcomDate('BEF 1 JAN 1900')).toMatchObject({
      qualifier: 'before',
      start: { year: 1900, month: 1, day: 1 },
    });
    expect(parseGedcomDate('AFT 1865')?.qualifier).toBe('after');
  });

  it('parses BET…AND ranges and FROM…TO periods', () => {
    const between = parseGedcomDate('BET 1850 AND 1855');
    expect(between).toMatchObject({
      qualifier: 'between',
      start: { year: 1850 },
      end: { year: 1855 },
    });
    expect(dateYear(between)).toBe(1853);
    expect(parseGedcomDate('FROM 1900 TO 1910')).toMatchObject({
      qualifier: 'from-to',
      start: { year: 1900 },
      end: { year: 1910 },
    });
    expect(parseGedcomDate('TO 1910')).toMatchObject({ qualifier: 'to', end: { year: 1910 } });
  });

  it('keeps unrecognised text as a phrase instead of failing', () => {
    expect(parseGedcomDate('(during the war)')).toMatchObject({
      qualifier: 'phrase',
      phrase: 'during the war',
    });
    expect(parseGedcomDate('Spring of the big flood')?.qualifier).toBe('phrase');
    expect(dateYear(parseGedcomDate('unknown'))).toBeNull();
  });

  it('handles dual years, Julian escapes, and US / ISO spellings', () => {
    expect(parseGedcomDate('11 FEB 1731/32')?.start).toEqual({
      year: 1731, month: 2, day: 11, dualYear: 1732,
    });
    expect(parseGedcomDate('@#DJULIAN@ 1 JAN 1700')).toMatchObject({
      calendar: 'JULIAN',
      start: { year: 1700, month: 1, day: 1 },
    });
    expect(parseGedcomDate('January 5, 1901')?.start).toEqual({ year: 1901, month: 1, day: 5 });
    expect(parseGedcomDate('1901-01-05')?.start).toEqual({ year: 1901, month: 1, day: 5 });
    expect(parseGedcomDate('INT 1850 (from the family bible)')).toMatchObject({
      qualifier: 'interpreted',
      phrase: 'FROM THE FAMILY BIBLE',
    });
  });

  it('formats, sorts, and converts', () => {
    const before = parseGedcomDate('BEF 1900')!;
    const exact = parseGedcomDate('1900')!;
    const after = parseGedcomDate('AFT 1900')!;
    expect(dateSortKey(before)! < dateSortKey(exact)!).toBe(true);
    expect(dateSortKey(after)! > dateSortKey(exact)!).toBe(true);
    expect(formatDateDisplay(parseGedcomDate('ABT 1850'))).toBe('abt. 1850');
    expect(formatDateDisplay(parseGedcomDate('BET 1850 AND 1855'))).toBe('bet. 1850 and 1855');
    expect(formatGedcomDateValue(parseGedcomDate('Abt. 12 Mar 1850')!)).toBe('ABT 12 MAR 1850');
    const js = gedcomDateToJsDate(parseGedcomDate('12 MAR 1850'));
    expect([js?.getFullYear(), js?.getMonth(), js?.getDate()]).toEqual([1850, 2, 12]);
    expect(gedcomDateToJsDate(parseGedcomDate('50'))?.getFullYear()).toBe(50);
  });

  it('round-trips every qualifier through formatGedcomDateValue', () => {
    for (const value of [
      '12 MAR 1850', 'ABT 1850', 'CAL 1850', 'EST 1850', 'BEF 1850', 'AFT 1850',
      'BET 1850 AND 1860', 'FROM 1850 TO 1860', 'FROM 1850', 'TO 1860', 'JAN 1850',
    ]) {
      expect(formatGedcomDateValue(parseGedcomDate(value)!)).toBe(value);
    }
  });
});
