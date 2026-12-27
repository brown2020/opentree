/** Name handling shared by the matching logic and the source adapters. */

const PARTICLES = new Set([
  'de', 'van', 'von', 'der', 'den', 'het', "'t", 'ter', 'ten', 'te', 'la', 'le', 'du', 'di', 'da', 'del', 'della', 'dos',
  'af', 'av', 'zu', 'zur', 'zum', 'st.', 'st', 'saint', 'fitz', 'ap', 'verch', 'ferch', 'ibn', 'mac',
]);

const TITLES = /^(sir|dame|lady|lord|dr\.?|rev\.?|reverend|capt\.?|captain|col\.?|colonel|gen\.?|general|hon\.?|mrs\.?|mr\.?|miss|elder|deacon|dea\.?|lt\.?|maj\.?|major|judge|governor|gov\.?)\s+/i;
const SUFFIX = /[, ]+(jr\.?|sr\.?|junior|senior|esq\.?|i{2,3}|iv|v|vi{1,3})$/i;

const NICKNAMES: Record<string, string> = {
  bill: 'william', will: 'william', willem: 'william', wm: 'william', bob: 'robert', rob: 'robert', robt: 'robert', dick: 'richard', rich: 'richard',
  jack: 'john', jno: 'john', johan: 'john', johannes: 'john', jan: 'john', jim: 'james', jas: 'james', joe: 'joseph', jos: 'joseph',
  chas: 'charles', charlie: 'charles', geo: 'george', thos: 'thomas', tom: 'thomas', sam: 'samuel', saml: 'samuel', ben: 'benjamin', benj: 'benjamin',
  betsy: 'elizabeth', betty: 'elizabeth', eliza: 'elizabeth', beth: 'elizabeth', liz: 'elizabeth', lizzie: 'elizabeth', elisabeth: 'elizabeth',
  peggy: 'margaret', maggie: 'margaret', margaretha: 'margaret', polly: 'mary', molly: 'mary', maria: 'mary', marie: 'mary',
  sally: 'sarah', sadie: 'sarah', kate: 'katherine', katie: 'katherine', catherine: 'katherine', catharina: 'katherine', katharine: 'katherine', kathryn: 'katherine',
  nancy: 'anne', ann: 'anne', anna: 'anne', annie: 'anne', hannah: 'anne', nell: 'eleanor', nellie: 'eleanor', ellen: 'eleanor', helen: 'eleanor',
  fanny: 'frances', frank: 'francis', harry: 'henry', hal: 'henry', hendrik: 'henry', ed: 'edward', ned: 'edward', ted: 'edward', teddy: 'theodore',
  andy: 'andrew', drew: 'andrew', alex: 'alexander', dan: 'daniel', dave: 'david', mike: 'michael', nick: 'nicholas', pete: 'peter', pieter: 'peter',
  phil: 'philip', steve: 'stephen', steven: 'stephen', walt: 'walter', abe: 'abraham', nat: 'nathaniel', patty: 'martha', jenny: 'jane', janet: 'jane',
  susan: 'susanna', susannah: 'susanna', sue: 'susanna', prissy: 'priscilla', becky: 'rebecca', rebekah: 'rebecca', fred: 'frederick', gus: 'augustus',
};

/** Lower-case, accent-free, punctuation-free text for comparison. */
export function fold(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ij/gi, 'y')
    .toLowerCase()
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function givenTokens(value: string): string[] {
  return fold(value).split(' ').filter((t) => t.length > 0 && !/^(jr|sr|ii|iii|iv)$/.test(t));
}

const canonicalGiven = (token: string) => NICKNAMES[token] ?? token;

/** 0 = different, 0.6 = initial or variant only, 1 = same first given name. */
export function givenNameSimilarity(a: string, b: string): number {
  const [x] = givenTokens(a);
  const [y] = givenTokens(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (canonicalGiven(x) === canonicalGiven(y)) return 0.9;
  if ((x.length === 1 || y.length === 1) && x[0] === y[0]) return 0.6;
  if (x.length > 4 && y.length > 4 && editDistance(x, y) === 1) return 0.8;
  return 0;
}

export function surnameSimilarity(a: string, b: string): number {
  const x = surnameKey(a);
  const y = surnameKey(b);
  if (!x || !y || x === 'unknown' || y === 'unknown') return 0;
  if (x === y) return 1;
  const longest = Math.max(x.length, y.length);
  const distance = editDistance(x, y);
  if (longest >= 5 && distance === 1) return 0.9;
  if (longest >= 8 && distance === 2) return 0.8;
  return 0;
}

/** Surname without particles or spacing, so "van der Berg" and "Vanderberg" agree. */
export function surnameKey(value: string): string {
  const tokens = fold(value).split(' ').filter(Boolean);
  const kept = tokens.filter((t) => !PARTICLES.has(t));
  const joined = (kept.length > 0 ? kept : tokens).join('');
  return joined.replace(/^(vander|vanden|vande|van)(?=[a-z]{4})/, '');
}

export function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 3) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length];
}

export interface SplitName {
  given: string;
  surname: string;
  title?: string;
}

/**
 * Split a display name into given name and surname. `familyNames` are the
 * surnames the source records for the person, when it has them.
 */
export function splitDisplayName(label: string, familyNames: string[] = []): SplitName {
  // "Margaret (?)" has no known surname, and "Mary Wynne (Wyne)" ends with a spelling variant.
  let text = label.replace(/\s*[([][^)\]]*[)\]]\s*$/, '').replace(/(^|\s)\?+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim() || label.trim();
  let title: string | undefined;
  const comma = text.indexOf(',');
  if (comma > 0 && !SUFFIX.test(text)) {
    title = text.slice(comma + 1).trim() || undefined;
    text = text.slice(0, comma).trim();
  }
  while (TITLES.test(text) && text.replace(TITLES, '').includes(' ')) text = text.replace(TITLES, '');
  const suffix = SUFFIX.exec(text)?.[1];
  const base = suffix ? text.replace(SUFFIX, '').trim() : text;
  const withSuffix = (given: string) => (suffix ? `${given} ${suffix}` : given);

  for (const family of familyNames) {
    const at = base.toLowerCase().lastIndexOf(family.toLowerCase());
    if (at > 0 && at + family.length === base.length) {
      const before = base.slice(0, at).trim().split(' ');
      const particles: string[] = [];
      while (before.length > 1 && PARTICLES.has(before[before.length - 1].toLowerCase())) particles.unshift(before.pop()!);
      return { given: withSuffix(before.join(' ')), surname: [...particles, family].join(' '), title };
    }
  }

  // "Joan of Kent" and "Henry II of England" have no surname; keep the byname whole.
  const byname = /^(.+?) (of .+)$/i.exec(base);
  if (byname) return { given: withSuffix(byname[1]), surname: byname[2], title };

  const tokens = base.split(' ');
  if (tokens.length === 1) return { given: withSuffix(base), surname: '', title };
  // A bare regnal name ("Henry II") is a given name with a number.
  if (suffix && tokens.length === 1) return { given: withSuffix(base), surname: '', title };
  let start = tokens.length - 1;
  while (start > 1 && PARTICLES.has(tokens[start - 1].toLowerCase())) start--;
  return { given: withSuffix(tokens.slice(0, start).join(' ')), surname: tokens.slice(start).join(' '), title };
}
