import type { AiContext } from './context';

/** Capitalized words that are fine even when the tree data never mentions them. */
const ALLOWED_WORDS = new Set(
  `i a an the he she they his her their him them it its this that these those there then when while after before during later
  in on at by for from of to with without and but or nor so yet as if about around between until since also both each
  january february march april may june july august september october november december
  monday tuesday wednesday thursday friday saturday sunday
  mr mrs miss ms dr st saint jr sr
  irish english scottish welsh british german italian swedish norwegian danish dutch french polish russian american canadian european
  catholic protestant lutheran methodist baptist presbyterian anglican episcopal jewish quaker church parish chapel cemetery
  census federal state county city town village province district world war army navy marine civil revolutionary great depression
  atlantic pacific ocean europe america north south east west united states kingdom
  familysearch ancestry find grave billiongraves freebmd national archives archive record records office registry register vital social security
  index indexes passenger list lists naturalization draft registration library congress newspaper newspapers obituary obituaries bible
  birth death marriage burial baptism christening residence occupation immigration emigration military probate will deed land tax
  life story family families unknown possibly probably likely perhaps however although because according no not yes one two three
  living relative relatives person people child children son daughter wife husband father mother parent parents brother sister
  sibling siblings grandfather grandmother grandparents uncle aunt cousin nephew niece`.split(/\s+/)
);

export interface GroundingReport {
  /** Citation IDs used in the text that are not in the context. */
  unknownIds: string[];
  /** Years and capitalized words in the text that never appear in the tree data. */
  unverified: string[];
}

const ID_RE = /\b([FSN]\d{1,4}|[PL]\d{1,4})\b/g;

export function citedIds(text: string): string[] {
  const ids = new Set<string>();
  for (const m of text.matchAll(/\[([^\]]+)\]/g)) {
    for (const id of m[1].matchAll(ID_RE)) ids.add(id[1]);
  }
  return [...ids];
}

/** All IDs a model may cite for this context. */
export function contextIds(context: AiContext): Set<string> {
  return new Set([
    ...context.facts.map((f) => f.id),
    ...context.sources.map((s) => s.id),
    ...context.notes.map((n) => n.id),
    ...context.people.map((p) => p.label),
  ]);
}

function vocabulary(context: AiContext, extra = ''): { words: Set<string>; years: Set<string> } {
  const corpus = `${context.text}\n${context.draftStory}\n${extra}`;
  const words = new Set(corpus.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z][a-z'’-]*/g) ?? []);
  const years = new Set(corpus.match(/\b\d{3,4}\b/g) ?? []);
  return { words, years };
}

/**
 * Check generated text against the tree data. Flags any year or proper noun
 * that does not appear anywhere in the context (a likely invention), and any
 * cited ID the context does not contain. Common words, demonyms, and
 * archive names are allowed. This is a safety net, not proof: it cannot tell
 * a correct date attached to the wrong event.
 */
export function checkGrounding(text: string, context: AiContext, extraAllowedText = ''): GroundingReport {
  const ids = contextIds(context);
  const unknownIds = citedIds(text).filter((id) => !ids.has(id));
  const { words, years } = vocabulary(context, extraAllowedText);
  const unverified = new Set<string>();
  const withoutCitations = text.replace(/\[[^\]]*\]/g, ' ');
  for (const y of withoutCitations.match(/\b1[0-9]{3}s?\b|\b20[0-9]{2}s?\b/g) ?? []) {
    const year = y.replace(/s$/, '');
    // "the 1880s" is fine when any year of that decade is in the data.
    const decadeOk = y.endsWith('s') && [...years].some((v) => v.startsWith(year.slice(0, 3)));
    if (!years.has(year) && !decadeOk) unverified.add(y);
  }
  // A lone capitalized word opening a sentence is usually ordinary English ("Together", "Sadly");
  // inside a sentence, or as part of a multi-word name, it is checked.
  for (const sentence of withoutCitations.split(/(?<=[.!?:;])\s+|\n+/)) {
    for (const m of sentence.matchAll(/[A-Z][A-Za-zà-ÿ'’-]+(?:\s+[A-Z][A-Za-zà-ÿ'’-]+)*/g)) {
      const tokens = m[0].split(/\s+/);
      const opensSentence = sentence.slice(0, m.index).replace(/["“'‘(\s]/g, '') === '';
      if (opensSentence && tokens.length === 1) continue;
      for (const token of tokens) {
        const norm = token.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’]s$/, '').replace(/[^a-z'’-]/g, '');
        if (!norm || ALLOWED_WORDS.has(norm) || words.has(norm)) continue;
        unverified.add(token.replace(/['’]s$/, ''));
      }
    }
  }
  return { unknownIds, unverified: [...unverified] };
}

/** Keep only citation IDs that exist in the context. */
export function filterCitations(ids: string[], context: AiContext): string[] {
  const known = contextIds(context);
  return [...new Set(ids.map((i) => i.trim()))].filter((i) => known.has(i));
}
