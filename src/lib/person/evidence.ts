import type { PersonCitation } from '@/lib/types/genealogy';

/**
 * Evidence grading in the spirit of the Genealogical Proof Standard, kept
 * deliberately simple: what kind of source backs a fact, and how many
 * independent sources agree. Other people's trees are never treated as
 * evidence — the copy-paste errors they spread are the biggest data-quality
 * problem on Ancestry and MyHeritage.
 */
export type SourceKind = 'record' | 'index' | 'authored' | 'tree' | 'unknown';
export type EvidenceGrade = 'strong' | 'moderate' | 'weak' | 'unsourced';

export const GRADE_LABELS: Record<EvidenceGrade, string> = {
  strong: 'Strong evidence',
  moderate: 'Moderate evidence',
  weak: 'Weak evidence',
  unsourced: 'No sources',
};

export const GRADE_HELP: Record<EvidenceGrade, string> = {
  strong: 'Two or more independent sources, including an original record.',
  moderate: 'One original record, or several derivative sources.',
  weak: 'Only family trees, compiled works, or sources rated unreliable.',
  unsourced: 'No citation yet. Add a source to back this fact.',
};

const TREE = /(family trees?|public member|world ?tree|one world|member trees?|family group sheets?|geni|wikitree|ancestral file|pedigree resource|familysearch family tree|myheritage family)/i;
const AUTHORED = /(millennium file|family data collection|biograph|genealog(y|ies) of|history of|family history|compiled|book|ancestry\.com family|famous|notable|wikidata|wikipedia|wikimedia)/i;
const INDEX = /(index|indexes|find a ?grave|billiongraves|abstracts?|extracted|database|social security death|transcription)/i;
const RECORD = /(census|certificate|register|registers|parish|church|baptism|christening|birth|death|marriage|burial|probate|wills?|military|draft|enlistment|pension|naturali[sz]ation|passenger|immigration|emigration|passport|vital|deed|land|court|city director|newspaper|obituar|tax|school)/i;

/** Classify a citation by its source title, refined by the GEDCOM QUAY value when present. */
export function classifySource(citation: Pick<PersonCitation, 'sourceTitle' | 'page'>): SourceKind {
  const title = `${citation.sourceTitle ?? ''}`;
  if (!title.trim()) return 'unknown';
  if (TREE.test(title)) return 'tree';
  if (AUTHORED.test(title)) return 'authored';
  // "England, Births and Christenings, 1538-1975" is an index; "1880 United States Federal Census" is a record image.
  if (INDEX.test(title)) return 'index';
  if (RECORD.test(title)) {
    const collection = /, \d{4}-\d{4}$/.test(title.trim()) && !/census|draft|passenger|naturali/i.test(title);
    return collection ? 'index' : 'record';
  }
  return 'unknown';
}

const WEIGHT: Record<SourceKind, number> = { record: 3, index: 2, unknown: 1, authored: 0.5, tree: 0 };

function quality(c: PersonCitation): number | null {
  const q = Number.parseInt(c.quality ?? '', 10);
  return Number.isFinite(q) && q >= 0 && q <= 3 ? q : null;
}

export interface FactEvidence {
  grade: EvidenceGrade;
  /** Distinct sources cited (trees excluded). */
  independentSources: number;
  kinds: SourceKind[];
}

/** Grade the citations behind one fact. */
export function gradeFact(citations: PersonCitation[]): FactEvidence {
  if (citations.length === 0) return { grade: 'unsourced', independentSources: 0, kinds: [] };
  const bySource = new Map<string, number>();
  const kinds = new Set<SourceKind>();
  for (const c of citations) {
    const kind = classifySource(c);
    kinds.add(kind);
    const q = quality(c);
    let weight = WEIGHT[kind];
    if (q === 3) weight = Math.max(weight, 3);
    else if (q === 2) weight = Math.max(weight, 2);
    else if (q !== null) weight = Math.min(weight, q === 1 ? 1 : 0);
    if (weight === 0) continue;
    const key = (c.sourceId ?? c.sourceTitle ?? c.page ?? '').toLowerCase();
    bySource.set(key, Math.max(bySource.get(key) ?? 0, weight));
  }
  const weights = [...bySource.values()];
  const independentSources = weights.length;
  const hasOriginal = weights.some((w) => w >= 3);
  let grade: EvidenceGrade;
  if (independentSources >= 2 && hasOriginal) grade = 'strong';
  else if (hasOriginal || weights.some((w) => w >= 2) || independentSources >= 2) grade = 'moderate';
  else grade = 'weak';
  return { grade, independentSources, kinds: [...kinds] };
}

/** Count of facts per grade, for a person-level summary. */
export function summarizeEvidence(grades: EvidenceGrade[]): Record<EvidenceGrade, number> {
  const out: Record<EvidenceGrade, number> = { strong: 0, moderate: 0, weak: 0, unsourced: 0 };
  for (const g of grades) out[g]++;
  return out;
}
