import type { Person } from '@/lib/types';
import { chartParents, type FamilyIndex } from './familyIndex';
import { birthYearOf, deathYearOf } from './search';
import { ahnentafelTitle } from './fanChart';
import { isTreatedAsLiving } from '@/lib/utils/personPrivacy';
import type { TreeIssue } from './treeChecker';

export interface HealthMetric {
  key: 'birthDate' | 'birthPlace' | 'deathRecord' | 'parents' | 'connected';
  label: string;
  /** People who meet the check. */
  have: number;
  /** People the check applies to. */
  of: number;
}

export interface TreeHealth {
  /** 0–100, the average of the metrics that apply. */
  score: number;
  metrics: HealthMetric[];
  /** People with no parents, children, or spouses in the tree. */
  isolatedIds: string[];
}

const DEATH_EXPECTED_AGE = 110;

function isPlaceholder(p: Person): boolean {
  return p.firstName === 'Living';
}

/**
 * Completeness of the tree in five plain measures. Redacted living people
 * are skipped so viewers and owners see the same proportions for the rest.
 */
export function treeHealth(persons: Person[], index: FamilyIndex, homeId: string | null, now = new Date()): TreeHealth {
  const people = persons.filter((p) => !isPlaceholder(p));
  const year = now.getFullYear();
  let birthDate = 0;
  let birthPlace = 0;
  let deathApplies = 0;
  let deathHave = 0;
  let parentsBoth = 0;
  const isolatedIds: string[] = [];

  for (const p of people) {
    const by = birthYearOf(p);
    if (by !== null) birthDate++;
    if (p.birthPlace?.trim()) birthPlace++;
    if (by !== null && year - by > DEATH_EXPECTED_AGE) {
      deathApplies++;
      if (deathYearOf(p) !== null || p.deathPlace) deathHave++;
    }
    const [father, mother] = chartParents(index, p.id);
    if (father && mother) parentsBoth++;
    const linked =
      (index.parents.get(p.id)?.length ?? 0) + (index.children.get(p.id)?.length ?? 0) + (index.spouses.get(p.id)?.length ?? 0);
    if (linked === 0) isolatedIds.push(p.id);
  }

  let connected = 0;
  if (homeId && index.byId.has(homeId)) {
    const seen = new Set([homeId]);
    const queue = [homeId];
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i];
      for (const n of [
        ...(index.parents.get(id) ?? []).map((x) => x.id),
        ...(index.children.get(id) ?? []),
        ...(index.spouses.get(id) ?? []),
      ]) {
        if (!seen.has(n)) {
          seen.add(n);
          queue.push(n);
        }
      }
    }
    connected = people.filter((p) => seen.has(p.id)).length;
  }

  const n = people.length;
  const metrics: HealthMetric[] = [
    { key: 'birthDate', label: 'Have a birth date', have: birthDate, of: n },
    { key: 'birthPlace', label: 'Have a birthplace', have: birthPlace, of: n },
    { key: 'deathRecord', label: `Born over ${DEATH_EXPECTED_AGE} years ago with a death record`, have: deathHave, of: deathApplies },
    { key: 'parents', label: 'Have both parents in the tree', have: parentsBoth, of: n },
    { key: 'connected', label: 'Connected to the home person', have: connected, of: homeId ? n : 0 },
  ];
  const applicable = metrics.filter((m) => m.of > 0);
  const score = applicable.length
    ? Math.round((applicable.reduce((sum, m) => sum + m.have / m.of, 0) / applicable.length) * 100)
    : 0;
  return { score, metrics, isolatedIds };
}

export type HintKind = 'missing-father' | 'missing-mother' | 'missing-birth-date' | 'missing-birth-place' | 'missing-death';

export const HINT_LABELS: Record<HintKind, string> = {
  'missing-father': 'Find father',
  'missing-mother': 'Find mother',
  'missing-birth-date': 'Find birth date',
  'missing-birth-place': 'Find birthplace',
  'missing-death': 'Find death record',
};

export interface ResearchHint {
  personId: string;
  ahnentafel: number;
  generation: number;
  /** "Great-grandmother" relative to the home person. */
  title: string;
  kinds: HintKind[];
  /** Suggested record types to search, from the person's dates and places. */
  suggestions: string[];
}

const CENSUS_YEARS = [1850, 1860, 1870, 1880, 1900, 1910, 1920, 1930, 1940, 1950];

/** Record types worth searching for this person, based on when and where they lived. */
export function recordSuggestions(person: Person, kinds: HintKind[]): string[] {
  const born = birthYearOf(person);
  const died = deathYearOf(person);
  const places = [person.birthPlace, person.deathPlace, ...(person.places ?? [])].filter(Boolean).join(' ').toLowerCase();
  const inUs = /\b(usa|united states|u\.s\.)\b/.test(places) || /, [a-z ]+, usa$/.test(places);
  const tips: string[] = [];
  if (born !== null && inUs) {
    const end = died ?? born + 80;
    const censuses = CENSUS_YEARS.filter((y) => y >= born && y <= end);
    if (censuses.length) tips.push(`US census ${censuses.slice(0, 3).join(', ')}${censuses.length > 3 ? '…' : ''} (lists household members and birthplaces)`);
  }
  if (kinds.includes('missing-father') || kinds.includes('missing-mother')) {
    tips.push('Birth or baptism record, or a marriage record that names parents');
    if (died !== null && died >= 1900) tips.push('Death certificate (usually names both parents)');
  }
  if (kinds.includes('missing-death') || kinds.includes('missing-birth-date')) {
    tips.push('Gravestone or cemetery record; obituary');
  }
  if (born !== null && born < 1900 && /ireland|germany|italy|sweden|norway|scotland|england|poland/.test(places) && inUs) {
    tips.push('Passenger list and naturalization record (immigration)');
  }
  return tips;
}

/**
 * Research opportunities on the home person's direct line, closest
 * generations first: ancestors with a missing parent ("end of line"),
 * missing birth date or place, or no death record though born long ago.
 * Living people are skipped.
 */
export function researchHints(index: FamilyIndex, homeId: string | null, maxGenerations = 10, now = new Date()): ResearchHint[] {
  if (!homeId || !index.byId.has(homeId)) return [];
  const hints: ResearchHint[] = [];
  const seen = new Set<string>();
  let level: { id: string; n: number }[] = [{ id: homeId, n: 1 }];
  for (let generation = 0; generation < maxGenerations && level.length; generation++) {
    const next: { id: string; n: number }[] = [];
    for (const { id, n } of level) {
      if (seen.has(id)) continue;
      seen.add(id);
      const person = index.byId.get(id)!;
      const [father, mother] = chartParents(index, id);
      if (father) next.push({ id: father, n: n * 2 });
      if (mother) next.push({ id: mother, n: n * 2 + 1 });
      if (isPlaceholder(person) || isTreatedAsLiving(person, now)) continue;
      const kinds: HintKind[] = [];
      if (!father) kinds.push('missing-father');
      if (!mother) kinds.push('missing-mother');
      const born = birthYearOf(person);
      if (born === null) kinds.push('missing-birth-date');
      if (!person.birthPlace?.trim()) kinds.push('missing-birth-place');
      if (born !== null && now.getFullYear() - born > DEATH_EXPECTED_AGE && deathYearOf(person) === null && !person.deathPlace) {
        kinds.push('missing-death');
      }
      if (kinds.length === 0) continue;
      hints.push({
        personId: id,
        ahnentafel: n,
        generation,
        title: ahnentafelTitle(n, person.gender),
        kinds,
        suggestions: recordSuggestions(person, kinds),
      });
    }
    level = next;
  }
  return hints;
}

/** Stable key for a Tree Checker issue, used to remember "not a problem" dismissals. */
export function issueKey(issue: Pick<TreeIssue, 'kind' | 'personIds'>): string {
  return `${issue.kind}:${[...issue.personIds].sort().join('+')}`;
}
