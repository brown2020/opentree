/**
 * GEDCOM 5.5.1 date values: exact dates, approximations (ABT / CAL / EST),
 * ranges (BEF / AFT / BET…AND), periods (FROM…TO), interpreted dates and
 * free-text phrases. Also accepts common non-standard spellings found in
 * Ancestry exports ("Abt. 1850", "January 5, 1901", "1901-01-05").
 */

export type DateQualifier =
  | 'exact'
  | 'about'
  | 'calculated'
  | 'estimated'
  | 'before'
  | 'after'
  | 'between'
  | 'from'
  | 'to'
  | 'from-to'
  | 'interpreted'
  | 'phrase';

export interface DatePart {
  year: number;
  month?: number; // 1-12
  day?: number;
  dualYear?: number;
  bc?: boolean;
}

export interface GedcomDate {
  original: string;
  qualifier: DateQualifier;
  start?: DatePart;
  end?: DatePart;
  phrase?: string;
  calendar?: string;
}

const MONTHS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
  JANUARY: 1, FEBRUARY: 2, MARCH: 3, APRIL: 4, JUNE: 6, JULY: 7,
  AUGUST: 8, SEPT: 9, SEPTEMBER: 9, OCTOBER: 10, NOVEMBER: 11, DECEMBER: 12,
  // Dutch, German, Scandinavian, and French spellings seen in Ancestry trees
  JANUARI: 1, FEBRUARI: 2, MAART: 3, MEI: 5, JUNI: 6, JULI: 7, AUGUSTUS: 8, OKTOBER: 10,
  JANUAR: 1, FEBRUAR: 2, MÄRZ: 3, MAERZ: 3, MARS: 3, MAI: 5, DEZEMBER: 12, DESEMBER: 12,
  JANVIER: 1, FÉVRIER: 2, FEVRIER: 2, AVRIL: 4, JUIN: 6, JUILLET: 7, AOÛT: 8, AOUT: 8,
  SEPTEMBRE: 9, OCTOBRE: 10, NOVEMBRE: 11, DÉCEMBRE: 12, DECEMBRE: 12, OKT: 10, DES: 12,
  MAJ: 5, JANUARII: 1, FEBRUARII: 2, AUGUSTI: 8, FEBR: 2, SEPTEMBRI: 9,
};

const QUALIFIER_WORD = /^(?:ABT|ABOUT|EST|CAL|CIRCA|CA|C)\.?\s*/;

/** Normalize common hand-typed variants into GEDCOM-like text before parsing. */
function normalizeDateText(input: string): { text: string; uncertain: boolean } {
  let text = input
    .replace(/([A-Z])(\d)/g, '$1 $2')
    .replace(/(\d)([A-Z])/g, '$1 $2')
    .replace(/\s*[–—]\s*/g, ' - ')
    .replace(/B\.\s*C\./g, 'B.C.')
    .replace(/^ABOUT\s*:\s*/, 'ABT ')
    .replace(/^(?:C:A|OM)\s+/, 'ABT ')
    .replace(/(\d{4})-00-00\b/g, '$1')
    .replace(/(^|\s)-(\d{1,4})\b/g, '$1$2 B.C.')
    .replace(/\s+A\.?\s?D\.?(?=\s|$)/g, '')
    .replace(/([A-Z]{3,})\.?-(\d{4})/g, '$1 $2')
    .trim();
  let uncertain = false;
  if (/\?+$/.test(text)) {
    uncertain = true;
    text = text.replace(/\s*\?+$/, '').trim();
  }
  const numeric = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (numeric) {
    let [a, b] = [Number(numeric[1]), Number(numeric[2])];
    // US month/day unless the first number cannot be a month.
    if (a > 12 && b <= 12) [a, b] = [b, a];
    const parts = [b > 0 ? String(b) : '', a > 0 && a <= 12 ? MONTH_ABBR[a - 1] : '', numeric[3]];
    text = parts.filter(Boolean).join(' ');
  }
  return { text, uncertain };
}

const MONTH_ABBR = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const SINGLE_PREFIX: [RegExp, DateQualifier][] = [
  [/^(ABT|ABOUT|CIRCA|CA|C)\b\.?\s*/, 'about'],
  [/^(CAL|CALC|CALCULATED)\b\.?\s*/, 'calculated'],
  [/^(EST|ESTIMATED)\b\.?\s*/, 'estimated'],
  [/^(BEF|BEFORE)\b\.?\s*/, 'before'],
  [/^(AFT|AFTER)\b\.?\s*/, 'after'],
];

export function parseGedcomDate(input: string | null | undefined): GedcomDate | null {
  if (!input) return null;
  const original = input.trim();
  if (!original) return null;

  let text = original.toUpperCase().replace(/\s+/g, ' ');
  let calendar: string | undefined;
  const calendarMatch = /@#D([A-Z ]+)@\s*/.exec(text);
  if (calendarMatch) {
    calendar = calendarMatch[1].trim();
    text = text.replace(/@#D[A-Z ]+@\s*/g, '').trim();
  }

  const result = (d: Omit<GedcomDate, 'original'>): GedcomDate => ({
    original,
    ...(calendar && calendar !== 'GREGORIAN' ? { calendar } : {}),
    ...d,
  });

  if (/^\(.*\)$/.test(text)) {
    return result({ qualifier: 'phrase', phrase: original.replace(/^\(|\)$/g, '') });
  }

  const normalized = normalizeDateText(text);
  text = normalized.text;
  if (normalized.uncertain) {
    const inner = parseGedcomDate(text);
    if (inner && inner.qualifier === 'exact') return { ...inner, original, qualifier: 'about' };
    if (inner && inner.qualifier !== 'phrase') return { ...inner, original };
    return result({ qualifier: 'phrase', phrase: original });
  }

  const interpreted = /^INT\.?\s+(.+?)(?:\s*\((.*)\))?$/.exec(text);
  if (interpreted) {
    const part = parseDatePart(interpreted[1]);
    if (part) {
      return result({ qualifier: 'interpreted', start: part, phrase: interpreted[2] });
    }
  }

  const between = /^(?:BET|BETWEEN)\.?\s+(.+?)\s+(?:AND|&|-|TO)\s+(.+)$/.exec(text);
  if (between) {
    const start = parseDatePart(between[1].replace(QUALIFIER_WORD, ''));
    const end = parseDatePart(between[2].replace(QUALIFIER_WORD, ''));
    if (start && end) return result({ qualifier: 'between', start, end });
  }

  // "Abt 522 To Abt 528", "1850 - 1855", "abt 956 - 970": an approximate span.
  const span = /^(.+?)\s+(?:TO|-)\s+(.+)$/.exec(text);
  if (span && !text.startsWith('FROM ')) {
    const start = parseDatePart(span[1].replace(QUALIFIER_WORD, ''));
    const end = parseDatePart(span[2].replace(QUALIFIER_WORD, ''));
    const startYear = start ? (start.bc ? -start.year : start.year) : NaN;
    const endYear = end ? (end.bc ? -end.year : end.year) : NaN;
    if (start && end && endYear >= startYear) return result({ qualifier: 'between', start, end });
  }

  const fromTo = /^FROM\s+(.+?)\s+TO\s+(.+)$/.exec(text);
  if (fromTo) {
    const start = parseDatePart(fromTo[1]);
    const end = parseDatePart(fromTo[2]);
    if (start && end) return result({ qualifier: 'from-to', start, end });
  }
  const from = /^FROM\s+(.+)$/.exec(text);
  if (from) {
    const start = parseDatePart(from[1]);
    if (start) return result({ qualifier: 'from', start });
  }
  const to = /^TO\s+(.+)$/.exec(text);
  if (to) {
    const end = parseDatePart(to[1]);
    if (end) return result({ qualifier: 'to', end });
  }

  for (const [re, qualifier] of SINGLE_PREFIX) {
    if (re.test(text)) {
      const part = parseDatePart(text.replace(re, ''));
      if (part) return result({ qualifier, start: part });
      return result({ qualifier: 'phrase', phrase: original });
    }
  }

  // "1850-1855" reads as a range in user-entered Ancestry dates.
  const dashRange = /^(\d{3,4})\s*-\s*(\d{3,4})$/.exec(text);
  if (dashRange && Number(dashRange[2]) > Number(dashRange[1])) {
    return result({
      qualifier: 'between',
      start: { year: Number(dashRange[1]) },
      end: { year: Number(dashRange[2]) },
    });
  }

  const exact = parseDatePart(text);
  if (exact) return result({ qualifier: 'exact', start: exact });

  return result({ qualifier: 'phrase', phrase: original });
}

function parseDatePart(raw: string): DatePart | null {
  let text = raw.trim().replace(/,/g, ' ').replace(/\s+/g, ' ');
  let bc = false;
  const bcMatch = /\s*(B\.?C\.?|BCE)$/.exec(text);
  if (bcMatch) {
    bc = true;
    text = text.slice(0, bcMatch.index).trim();
  }

  const iso = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(text);
  if (iso) {
    return validPart({ year: +iso[1], month: +iso[2], day: iso[3] ? +iso[3] : undefined, bc });
  }

  const tokens = text.split(' ').filter(Boolean);
  if (tokens.length === 0 || tokens.length > 3) return null;

  const yearToken = tokens[tokens.length - 1];
  const yearMatch = /^(\d{1,5})(?:[/-](\d{1,4}))?$/.exec(yearToken);
  if (!yearMatch) return null;
  const year = Number(yearMatch[1]);
  // Old Style dual years ("1684/85", "1474-5", "1620/1621") must be consecutive years.
  if (yearMatch[2] && resolveDualYear(year, yearMatch[2]) !== year + 1) return null;
  // A bare 1-2 digit number is almost always an age typed into a date field, not a year.
  // Zero-padded years ("0080") are real early dates and are kept.
  if (yearMatch[1].length <= 2 && !bc && tokens.length === 1) return null;
  const dualYear = yearMatch[2] ? resolveDualYear(year, yearMatch[2]) : undefined;
  const rest = tokens.slice(0, -1);

  if (rest.length === 0) return validPart({ year, dualYear, bc });

  if (rest.length === 1) {
    const month = MONTHS[rest[0].replace(/\.$/, '')];
    return month ? validPart({ year, month, dualYear, bc }) : null;
  }

  // "12 JAN 1850" or "JAN 12 1850" / "January 12, 1850"
  const [a, b] = rest;
  const monthA = MONTHS[a.replace(/\.$/, '')];
  const monthB = MONTHS[b.replace(/\.$/, '')];
  if (/^\d{1,2}$/.test(a) && monthB) return validPart({ year, month: monthB, day: +a, dualYear, bc });
  if (monthA && /^\d{1,2}$/.test(b)) return validPart({ year, month: monthA, day: +b, dualYear, bc });
  return null;
}

function resolveDualYear(year: number, suffix: string): number {
  if (suffix.length >= 3) return Number(suffix);
  const base = suffix.length === 1 ? Math.floor(year / 10) * 10 : Math.floor(year / 100) * 100;
  const step = suffix.length === 1 ? 10 : 100;
  const candidate = base + Number(suffix);
  return candidate < year ? candidate + step : candidate;
}

function validPart(part: DatePart): DatePart | null {
  if (!Number.isFinite(part.year) || part.year < 1 || part.year > 9999) return null;
  if (part.month !== undefined && (part.month < 1 || part.month > 12)) return null;
  if (part.day !== undefined && (part.day < 1 || part.day > 31)) return null;
  const clean: DatePart = { year: part.year };
  if (part.month) clean.month = part.month;
  if (part.day) clean.day = part.day;
  if (part.dualYear) clean.dualYear = part.dualYear;
  if (part.bc) clean.bc = true;
  return clean;
}

/** Best single year for sorting, age math and living-person checks. */
export function dateYear(date: GedcomDate | null | undefined): number | null {
  if (!date) return null;
  const part = representativePart(date);
  if (!part) return null;
  if (part.bc) return -part.year;
  if (date.qualifier === 'between' && date.start && date.end) {
    return Math.round((date.start.year + date.end.year) / 2);
  }
  return part.dualYear ?? part.year;
}

function representativePart(date: GedcomDate): DatePart | undefined {
  return date.start ?? date.end;
}

/**
 * Numeric sort key (YYYYMMDD-like). "Before" sorts just before its year,
 * "after" just after; unparseable phrases return null.
 */
export function dateSortKey(date: GedcomDate | null | undefined): number | null {
  if (!date) return null;
  const part = representativePart(date);
  if (!part) return null;
  const year = part.bc ? -part.year : (part.dualYear ?? part.year);
  let key = year * 10000 + (part.month ?? 0) * 100 + (part.day ?? 0);
  if (date.qualifier === 'before') key -= 1;
  if (date.qualifier === 'after') key += 1;
  if (date.qualifier === 'between' && date.start && date.end) {
    key = Math.round((date.start.year + date.end.year) / 2) * 10000;
  }
  return key;
}

/** A JS Date suitable for the app's single-date fields, or null for phrases. */
export function gedcomDateToJsDate(date: GedcomDate | null | undefined): Date | null {
  if (!date) return null;
  const part = representativePart(date);
  if (!part || part.bc) return null;
  const year = date.qualifier === 'between' && date.start && date.end
    ? Math.round((date.start.year + date.end.year) / 2)
    : (part.dualYear ?? part.year);
  const result = new Date(2000, (part.month ?? 1) - 1, part.day ?? 1, 12);
  result.setFullYear(year);
  return result;
}

function formatPartGedcom(part: DatePart): string {
  const year = part.dualYear
    ? `${part.year}/${String(part.dualYear).slice(-2)}`
    : String(part.year);
  const pieces = [
    part.day ? String(part.day) : '',
    part.month ? MONTH_ABBR[part.month - 1] : '',
    year,
  ].filter(Boolean);
  return `${pieces.join(' ')}${part.bc ? ' B.C.' : ''}`;
}

function formatPartDisplay(part: DatePart): string {
  const year = part.dualYear
    ? `${part.year}/${String(part.dualYear).slice(-2)}`
    : String(part.year);
  const pieces = [
    part.day ? String(part.day) : '',
    part.month ? MONTH_SHORT[part.month - 1] : '',
    year,
  ].filter(Boolean);
  return `${pieces.join(' ')}${part.bc ? ' BC' : ''}`;
}

/** Normalized GEDCOM 5.5.1 date string (round-trips through parseGedcomDate). */
export function formatGedcomDateValue(date: GedcomDate): string {
  const calendar = date.calendar ? `@#D${date.calendar}@ ` : '';
  const s = date.start ? formatPartGedcom(date.start) : '';
  const e = date.end ? formatPartGedcom(date.end) : '';
  switch (date.qualifier) {
    case 'exact': return `${calendar}${s}`;
    case 'about': return `${calendar}ABT ${s}`;
    case 'calculated': return `${calendar}CAL ${s}`;
    case 'estimated': return `${calendar}EST ${s}`;
    case 'before': return `${calendar}BEF ${s}`;
    case 'after': return `${calendar}AFT ${s}`;
    case 'between': return `${calendar}BET ${s} AND ${e}`;
    case 'from': return `${calendar}FROM ${s}`;
    case 'to': return `${calendar}TO ${e}`;
    case 'from-to': return `${calendar}FROM ${s} TO ${e}`;
    case 'interpreted': return `${calendar}INT ${s}${date.phrase ? ` (${date.phrase})` : ''}`;
    case 'phrase': return `(${(date.phrase ?? date.original).replace(/[()]/g, '')})`;
  }
}

/** Human-readable form, e.g. "abt. 1850", "bet. 1850 and 1855", "12 Jan 1850". */
export function formatDateDisplay(date: GedcomDate | null | undefined): string {
  if (!date) return '';
  const s = date.start ? formatPartDisplay(date.start) : '';
  const e = date.end ? formatPartDisplay(date.end) : '';
  switch (date.qualifier) {
    case 'exact': return s;
    case 'about': return `abt. ${s}`;
    case 'calculated': return `calc. ${s}`;
    case 'estimated': return `est. ${s}`;
    case 'before': return `bef. ${s}`;
    case 'after': return `aft. ${s}`;
    case 'between': return `bet. ${s} and ${e}`;
    case 'from': return `from ${s}`;
    case 'to': return `to ${e}`;
    case 'from-to': return `${s} – ${e}`;
    case 'interpreted': return date.phrase ? `${s} (${date.phrase})` : s;
    case 'phrase': return date.phrase ?? date.original;
  }
}

/** Display a stored GEDCOM date string, falling back to the raw text. */
export function displayGedcomDateString(value: string | null | undefined): string {
  if (!value) return '';
  return formatDateDisplay(parseGedcomDate(value)) || value;
}

/** Year of a stored GEDCOM date string. */
export function gedcomDateStringYear(value: string | null | undefined): number | null {
  return dateYear(parseGedcomDate(value));
}

/** The years a date allows. "BEF 1780" says when at the latest, not that it was 1780. */
export function gedcomYearRange(value: string | null | undefined): { from: number | null; to: number | null } {
  const date = parseGedcomDate(value);
  const year = dateYear(date);
  if (date?.qualifier === 'before' || date?.qualifier === 'to') return { from: null, to: year };
  if (date?.qualifier === 'after' || date?.qualifier === 'from') return { from: year, to: null };
  if (date?.qualifier === 'between' || date?.qualifier === 'from-to') return { from: date.start?.year ?? year, to: date.end?.year ?? year };
  return { from: year, to: year };
}

/** Sort key of a stored GEDCOM date string. */
export function gedcomDateStringSortKey(value: string | null | undefined): number | null {
  return dateSortKey(parseGedcomDate(value));
}

/** GEDCOM date string for a JS Date (exact day). */
export function jsDateToGedcom(date: Date): string {
  return `${date.getDate()} ${MONTH_ABBR[date.getMonth()]} ${date.getFullYear()}`;
}
