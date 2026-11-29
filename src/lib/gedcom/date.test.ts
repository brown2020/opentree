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
    expect(gedcomDateToJsDate(parseGedcomDate('12 MAR 50'))?.getFullYear()).toBe(50);
    expect(parseGedcomDate('80')?.qualifier).toBe('phrase');
    expect(parseGedcomDate('0080')?.start).toEqual({ year: 80 });
    expect(parseGedcomDate('465 BC')?.start).toEqual({ year: 465, bc: true });
    expect(parseGedcomDate('8 februari 1890')?.start).toEqual({ year: 1890, month: 2, day: 8 });
    expect(parseGedcomDate('29 jan. 2014')?.start).toEqual({ year: 2014, month: 1, day: 29 });
    expect(parseGedcomDate('Abt. 17 Oct 1645')).toMatchObject({ qualifier: 'about', start: { year: 1645, month: 10, day: 17 } });
  });

  it('accepts hand-typed variants found in real Ancestry trees', () => {
    expect(parseGedcomDate('Bet. 1762–1855')).toMatchObject({ qualifier: 'between', start: { year: 1762 }, end: { year: 1855 } });
    expect(parseGedcomDate('Abt 522 To Abt 528')).toMatchObject({ qualifier: 'between', start: { year: 522 }, end: { year: 528 } });
    expect(parseGedcomDate('BET ABT 1762 TO ABT 1763')).toMatchObject({ qualifier: 'between' });
    expect(parseGedcomDate('24Oct1924')?.start).toEqual({ year: 1924, month: 10, day: 24 });
    expect(parseGedcomDate('Abt1581')).toMatchObject({ qualifier: 'about', start: { year: 1581 } });
    expect(parseGedcomDate('10/24/1957')?.start).toEqual({ year: 1957, month: 10, day: 24 });
    expect(parseGedcomDate('27/06/1449')?.start).toEqual({ year: 1449, month: 6, day: 27 });
    expect(parseGedcomDate('00/00/1731')?.start).toEqual({ year: 1731 });
    expect(parseGedcomDate('20 Maj 1887')?.start).toEqual({ year: 1887, month: 5, day: 20 });
    expect(parseGedcomDate('About:1470-00-00')).toMatchObject({ qualifier: 'about', start: { year: 1470 } });
    expect(parseGedcomDate('C:a 1721')?.qualifier).toBe('about');
    expect(parseGedcomDate('437 AD')?.start).toEqual({ year: 437 });
    expect(parseGedcomDate('-0460')?.start).toEqual({ year: 460, bc: true });
    expect(parseGedcomDate('1654?')).toMatchObject({ qualifier: 'about', start: { year: 1654 } });
    expect(parseGedcomDate('5 March 1684-5')?.start).toEqual({ year: 1684, month: 3, day: 5, dualYear: 1685 });
    expect(parseGedcomDate('1620/1621')?.start).toEqual({ year: 1620, dualYear: 1621 });
    expect(parseGedcomDate('1884 - 1891')?.qualifier).toBe('between');
    expect(parseGedcomDate('Unknown')?.qualifier).toBe('phrase');
    expect(parseGedcomDate('23 Jun')?.qualifier).toBe('phrase');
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
