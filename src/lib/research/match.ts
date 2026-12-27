import type { Gender } from '@/lib/types';
import { fold, givenNameSimilarity, surnameSimilarity } from './names';

/** What matching needs to know about someone already in the tree. */
export interface KnownPerson {
  given: string;
  surname: string;
  /** Maiden and other names recorded for the person. */
  otherSurnames?: string[];
  gender: Gender;
  birthYear: number | null;
  deathYear: number | null;
  birthPlace?: string | null;
  deathPlace?: string | null;
  /** Full names of recorded parents, spouses, and children. */
  relatives?: string[];
}

export interface CandidatePerson {
  given: string;
  surname: string;
  altNames?: string[];
  gender: Gender;
  birthYear: number | null;
  deathYear: number | null;
  birthPlace?: string | null;
  deathPlace?: string | null;
  relatives?: string[];
}

export interface MatchResult {
  score: number;
  /** Independent details that agree, in plain words. */
  agreements: string[];
  conflicts: string[];
}

const NO_MATCH: MatchResult = { score: 0, agreements: [], conflicts: ['Different name'] };

const GENERIC_PLACE = new Set(['united states', 'usa', 'united states of america', 'united kingdom', 'england', 'kingdom of england', 'great britain', 'uk']);

/** True when the most specific place names agree, not merely the country. */
export function placesAgree(a: string | null | undefined, b: string | null | undefined): boolean {
  const parts = (v: string | null | undefined) =>
    (v ?? '').split(',').map((p) => fold(p)).filter((p) => p && !GENERIC_PLACE.has(p));
  const x = parts(a);
  const y = new Set(parts(b));
  return x.some((p) => y.has(p));
}

function splitFull(full: string): { given: string; surname: string } {
  const tokens = full.trim().split(/\s+/);
  return { given: tokens[0] ?? '', surname: tokens.slice(1).join(' ') };
}

export function sameRelative(a: string, b: string): boolean {
  const x = splitFull(a);
  const y = splitFull(b);
  if (givenNameSimilarity(x.given, y.given) < 0.8) return false;
  if (!x.surname || !y.surname) return false;
  const last = (v: string) => v.split(' ').slice(-1)[0];
  return surnameSimilarity(x.surname, y.surname) >= 0.8 || surnameSimilarity(last(x.surname), last(y.surname)) >= 0.8;
}

function bestNameScore(known: KnownPerson, cand: CandidatePerson): number {
  const knownSurnames = [known.surname, ...(known.otherSurnames ?? [])].filter(Boolean);
  const candidateNames = [
    { given: cand.given, surname: cand.surname },
    ...(cand.altNames ?? []).map((n) => {
      const tokens = n.trim().split(/\s+/);
      return { given: tokens.slice(0, -1).join(' ') || n, surname: tokens[tokens.length - 1] ?? '' };
    }),
  ];
  let best = 0;
  for (const surname of knownSurnames) {
    for (const c of candidateNames) {
      const score = Math.min(givenNameSimilarity(known.given, c.given), surnameSimilarity(surname, c.surname));
      if (score > best) best = score;
    }
  }
  return best;
}

/**
 * Score whether an external person is the same as someone in the tree.
 *
 * The name must agree first. Each further detail that agrees (birth, death,
 * places, named relatives) adds weight; a contradiction removes far more than
 * an agreement adds, because linking the wrong person poisons every
 * generation above.
 */
export function scoreMatch(known: KnownPerson, cand: CandidatePerson): MatchResult {
  const name = bestNameScore(known, cand);
  if (name < 0.6) return NO_MATCH;
  if (known.gender !== 'unknown' && cand.gender !== 'unknown' && known.gender !== cand.gender) {
    return { score: 0, agreements: [], conflicts: ['Different sex recorded'] };
  }
  const agreements: string[] = [];
  const conflicts: string[] = [];
  let score = 30 * name;

  const year = (label: string, a: number | null, b: number | null) => {
    if (a === null || b === null) return;
    const gap = Math.abs(a - b);
    if (gap === 0) { score += 28; agreements.push(`${label} in ${b}`); }
    else if (gap <= 2) { score += 20; agreements.push(`${label} within ${gap} ${gap === 1 ? 'year' : 'years'} (${b})`); }
    else if (gap <= 5) score += 4;
    else { score -= gap <= 10 ? 25 : 80; conflicts.push(`${label} ${a} in your tree, ${b} here`); }
  };
  year('Born', known.birthYear, cand.birthYear);
  year('Died', known.deathYear, cand.deathYear);

  if (placesAgree(known.birthPlace, cand.birthPlace)) { score += 14; agreements.push('Same birthplace'); }
  if (placesAgree(known.deathPlace, cand.deathPlace)) { score += 12; agreements.push('Same place of death'); }

  const matched = (known.relatives ?? []).filter((r) => (cand.relatives ?? []).some((c) => sameRelative(r, c)));
  if (matched.length > 0) {
    score += Math.min(2, matched.length) * 26;
    agreements.push(`Related to ${matched.slice(0, 2).join(' and ')}`);
  }
  return { score: Math.max(0, Math.min(100, Math.round(score))), agreements, conflicts };
}

export type MatchDecision = 'accept' | 'review' | 'reject';

/**
 * Accept only when at least two independent details besides the name agree,
 * nothing conflicts, and no other candidate comes close. A name plus one
 * detail is worth asking about; anything less is a coincidence.
 */
export function decideMatch(best: MatchResult, runnerUpScore: number): MatchDecision {
  if (best.agreements.length === 0) return 'reject';
  if (best.conflicts.length > 0) return best.agreements.length >= 2 && best.score >= 45 ? 'review' : 'reject';
  if (best.agreements.length >= 2 && best.score >= 66 && best.score - runnerUpScore >= 12) return 'accept';
  return best.score >= 45 ? 'review' : 'reject';
}

/** Lighter test for two people already tied together by a shared child. */
export function sameParent(known: KnownPerson, cand: CandidatePerson): 'same' | 'unsure' | 'different' {
  const name = bestNameScore(known, cand);
  const given = givenNameSimilarity(known.given, cand.given);
  const gap = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.abs(a - b));
  const born = gap(known.birthYear, cand.birthYear);
  const died = gap(known.deathYear, cand.deathYear);
  const clash = (born !== null && born > 10) || (died !== null && died > 5);
  if (name >= 0.8 && !clash) return 'same';
  // Women are often recorded under a married name in one place and a maiden name in the other.
  if (given >= 0.9 && !clash && ((born !== null && born <= 2) || (died !== null && died <= 1))) return 'same';
  if (given >= 0.6 && !clash) return 'unsure';
  return 'different';
}
