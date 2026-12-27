import { editDistance, fold } from '@/lib/research/names';

/**
 * Quotes are the backbone of the researcher: nothing is saved unless the
 * quoted words really are in a source it opened. Comparison ignores case,
 * accents, punctuation and line breaks, which vary between a page and a quote.
 */

/** Letters and digits of any script, single-spaced. */
export function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u00ad]/g, '')
    // Words split across lines in scanned books: "gene-\nalogy".
    .replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, '$1$2')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const MIN_QUOTE = 12;

/** True when the quote appears in the text. "…" or "..." may join passages that appear in order. */
export function quoteAppears(text: string, quote: string): boolean {
  const parts = quote.split(/\s*(?:\[?…\]?|\[?\.{3,}\]?)\s*/).map(normalize).filter(Boolean);
  if (parts.length === 0 || parts.join(' ').length < MIN_QUOTE) return false;
  const haystack = ` ${normalize(text)} `;
  let from = 0;
  for (const part of parts) {
    const at = haystack.indexOf(` ${part} `, from);
    if (at < 0) return false;
    // Joined passages must be near each other, or two strangers could be spliced into one family.
    if (from > 0 && at - from > 1500) return false;
    from = at + part.length;
  }
  return true;
}

/** Whether two quotes come from one passage, such as a family's entry in a town history. */
export function sameEntry(text: string, a: string, b: string, within = 3000): boolean {
  const haystack = normalize(text);
  const find = (quote: string) => haystack.indexOf(normalize(quote.split(/…|\.{3}/).find((p) => normalize(p).length > 3) ?? quote));
  const [from, to] = [find(a), find(b)].sort((x, y) => x - y);
  return from >= 0 && to - from <= within && !haystack.slice(from, to).includes(normalize(GAP));
}

/** The passage around a quote, for the second reader to judge it in context. */
export function around(text: string, quote: string, radius = 700): string {
  const first = quote.split(/…|\.{3}/).map((p) => p.trim()).find((p) => p.length > 3) ?? quote;
  const words = normalize(first).split(' ').slice(0, 8);
  if (words.length === 0) return '';
  const pattern = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^\\p{L}\\p{N}]+'), 'iu');
  const plain = text.normalize('NFKD').replace(/[\u0300-\u036f\u00ad]/g, '');
  const at = pattern.exec(plain)?.index ?? 0;
  const start = Math.max(0, at - radius);
  return `${start > 0 ? '…' : ''}${plain.slice(start, at + first.length + radius).trim()}…`;
}

/** Whether a name occurs in a text, allowing one wrong letter in longer words (old spelling, scanning errors). */
export function nameAppears(text: string, name: string): boolean {
  const wanted = fold(name).split(' ').filter((w) => w.length > 1);
  if (wanted.length === 0) return false;
  const words = new Set(fold(text).split(' '));
  return wanted.some((w) => words.has(w) || (w.length >= 5 && [...words].some((x) => Math.abs(x.length - w.length) <= 1 && editDistance(x, w) <= 1)));
}

/** Marks skipped text. It is made of words so that a quote can never run across it. */
export const GAP = '\n[… text left out …]\n';

/**
 * The parts of a long text that matter. With search words, the densest
 * passages are returned in reading order; otherwise the text is paged.
 */
export function excerpt(text: string, options: { find?: string[]; page?: number; maxChars?: number } = {}): { text: string; page: number; pages: number } {
  const { find = [], page = 1, maxChars = 7000 } = options;
  const pages = Math.max(1, Math.ceil(text.length / maxChars));
  const phrases = find.map((f) => fold(f)).filter((f) => f.includes(' '));
  const words = [...new Set(find.flatMap((f) => fold(f).split(' ')).filter((w) => w.length > 2))];
  if (text.length <= maxChars) return { text, page: 1, pages: 1 };
  if (words.length === 0) {
    const at = Math.min(Math.max(1, page), pages);
    return { text: text.slice((at - 1) * maxChars, at * maxChars), page: at, pages };
  }
  const size = 900;
  const windows: { at: number; score: number }[] = [];
  for (let at = 0; at < text.length; at += size) {
    const chunk = ` ${fold(text.slice(Math.max(0, at - 60), at + size + 60))} `;
    const score = words.reduce((sum, w) => sum + (chunk.includes(` ${w} `) ? 3 : chunk.includes(w) ? 1 : 0), 0) + (phrases.some((p) => chunk.includes(` ${p} `)) ? 5 : 0);
    if (score > 0) windows.push({ at, score });
  }
  if (windows.length === 0) return { text: `(None of the words you asked for appear in this source. It begins:)\n${text.slice(0, 1200)}`, page: 1, pages };
  windows.sort((a, b) => b.score - a.score || a.at - b.at);
  const perPage = Math.floor(maxChars / size);
  const found = Math.max(1, Math.ceil(windows.length / perPage));
  const at = Math.min(Math.max(1, page), found);
  const picked = windows.slice((at - 1) * perPage, at * perPage).sort((a, b) => a.at - b.at);
  let out = '';
  let last = -1;
  for (const w of picked) {
    if (w.at !== last) out += out ? GAP : '';
    out += text.slice(w.at, w.at + size);
    last = w.at + size;
  }
  return { text: out, page: at, pages: found };
}
