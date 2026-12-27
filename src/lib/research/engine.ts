import type { Person, Relationship, RelationshipType } from '@/lib/types';
import type { Pedigree, PersonCitation } from '@/lib/types/genealogy';
import { buildFamilyIndex, chartParents, pairKey, type FamilyIndex } from '@/lib/tree/familyIndex';
import {
  collectGeo, externalCandidate, externalCitation, externalDraft, isNamed, isSearchable, knownPerson, lifeSpan, mayBeLiving,
  personDocId, personName, recordCitation, recordDraft, sourceName, yearOf, type PersonDraft,
} from './drafts';
import {
  applyEntry, workKey, type AddedPerson, type FeedItem, type JournalEntry, type ResearchState, type Review, type RunOptions, type RunState, type WorkItem,
} from './journal';
import { decideMatch, sameParent, sameRelative, scoreMatch } from './match';
import { checkParent, decideParent, type ParentDecision } from './plausibility';
import type { LookupRequest } from './requests';
import type { ArchiveRecord, Biography, ExternalId, ExternalLink, ExternalPerson, LicensedPhoto, RecordPerson, ResearchSourceId } from './types';

export interface RelationshipDraft {
  id: string;
  type: RelationshipType;
  person1Id: string;
  person2Id: string;
  pedigree?: Pedigree;
  marriageDateText?: string;
  marriagePlace?: string;
  citations: PersonCitation[];
  /** Why research connected these two people. */
  notes: string[];
}

export interface FillDraft { personId: string; draft: Partial<PersonDraft>; photo?: { photoId: string; path: string; url: string; caption: string } }

/** Everything one step changes; committed atomically together with its journal entry. */
export interface StepWrite {
  /** Tree people the step relies on. If one is gone, nothing is written. */
  requires: string[];
  create: PersonDraft[];
  relate: RelationshipDraft[];
  fill: FillDraft[];
  entry: JournalEntry;
}

export interface ResearchIO {
  lookup<T>(request: LookupRequest, signal: AbortSignal): Promise<T>;
  /** The tree as it is now, including edits the user made during the run. */
  tree(): { persons: Person[]; relationships: Relationship[] };
  /** Returns the entry as actually applied, or null when a required person no longer exists. */
  commit(step: StepWrite): Promise<JournalEntry | null>;
  storePhoto(personId: string, ext: ExternalId, photo: LicensedPhoto, signal: AbortSignal): Promise<{ photoId: string; path: string; url: string } | null>;
  now(): number;
  wait(ms: number, signal: AbortSignal): Promise<void>;
}

export interface EngineOptions {
  io: ResearchIO;
  state: ResearchState;
  userId: string;
  familySearch: boolean;
  onChange: () => void;
}

export interface Engine {
  start(startPersonId: string, options: RunOptions): Promise<void>;
  /** Continue the latest run; `more` raises its limits. */
  resume(more?: Partial<RunOptions>): Promise<void>;
  pause(): Promise<void>;
  resolve(reviewId: string, accepted: boolean): Promise<void>;
  /** Stop without writing anything, e.g. when signing out. */
  dispose(): void;
  isRunning(): boolean;
  /** What is being looked up right now, in plain words. */
  activity(): string[];
  /** Lookups that kept failing and will be retried on the next resume. */
  failures(): number;
}

export class ResearchError extends Error {
  constructor(readonly code: 'no-ancestor' | 'person-missing', message: string) {
    super(message);
    this.name = 'ResearchError';
  }
}

type Lane = 'search' | 'lineage' | 'records' | 'story';
const LANE: Record<WorkItem['kind'], Lane> = { search: 'search', lineage: 'lineage', children: 'lineage', records: 'records', story: 'story' };
const LANE_WIDTH: Record<Lane, number> = { search: 3, lineage: 2, records: 1, story: 3 };
const LINEAGE_BATCH = 25;
const MAX_SEEDS = 80;
const SIBLING_GENERATIONS = 3;
const MAX_CHILDREN = 16;
const RETRY_MS = [1500, 5000, 15000];
/** Before this year published pedigrees are mostly legend. */
const EARLIEST_YEAR = 800;

const DUTCH_PLACE = /\b(netherlands|nederland|holland|the hague|belgi(um|ë|e)|flanders|vlaanderen|gelderland|utrecht|friesland|fryslân|groningen|drenthe|overijssel|flevoland|zeeland|noord-brabant|limburg|amsterdam|rotterdam|'s-gravenhage|antwerp(en)?|leiden|haarlem|zwolle|arnhem|nijmegen|eindhoven|tilburg|breda|middelburg|leeuwarden|assen|dordrecht|delft|gouda|alkmaar)\b/i;
const DUTCH_NAME = /^(van|van der|van den|van de|de|den|der|ter|ten|te)\s/i;

export const parentRelId = (parentId: string, childId: string) => `r-p-${parentId}-${childId}`.slice(0, 400);
export const spouseRelId = (a: string, b: string) => `r-s-${[a, b].sort().join('-')}`.slice(0, 400);

export function createEngine({ io, state, userId, familySearch, onChange }: EngineOptions): Engine {
  const cache = new Map<ExternalId, ExternalPerson | null>();
  const inFlight = new Map<string, string>();
  const active: Record<Lane, number> = { search: 0, lineage: 0, records: 0, story: 0 };
  const attempts = new Map<string, number>();
  const failed = new Set<string>();
  let abort = new AbortController();
  let running = false;
  let quiet: string[] = [];
  let lastSeq = 0;
  let chain: Promise<unknown> = Promise.resolve();
  let finished: { resolve: () => void; reject: (e: unknown) => void } | null = null;

  const run = (): RunState => {
    if (!state.latest) throw new Error('No research run');
    return state.latest;
  };
  const nextSeq = () => (lastSeq = Math.max(io.now(), lastSeq + 1, (state.latest?.feed.at(-1)?.at ?? 0) + 1));

  /** Planning reads the tree and committing changes it, so the two never interleave. */
  function exclusive<T>(task: () => Promise<T>): Promise<T> {
    const next = chain.then(task, task);
    chain = next.catch(() => undefined);
    return next;
  }

  let indexed: { persons: Person[]; relationships: Relationship[]; index: FamilyIndex } | null = null;
  function index(): FamilyIndex {
    const { persons, relationships } = io.tree();
    if (indexed?.persons !== persons || indexed.relationships !== relationships) {
      indexed = { persons, relationships, index: buildFamilyIndex(persons, relationships) };
    }
    return indexed.index;
  }

  async function commit(write: Partial<Omit<StepWrite, 'entry'>> & { entry: Partial<JournalEntry> }): Promise<boolean> {
    const flushed = quiet;
    quiet = [];
    const entry: JournalEntry = { k: 'step', runId: run().runId, seq: nextSeq(), userId, ...write.entry, done: [...(write.entry.done ?? []), ...flushed] };
    let applied: JournalEntry | null;
    try {
      applied = await io.commit({ requires: write.requires ?? [], create: write.create ?? [], relate: write.relate ?? [], fill: write.fill ?? [], entry });
    } catch (error) {
      quiet = [...flushed, ...quiet];
      throw error;
    }
    if (!applied) {
      // Someone the step builds on was deleted meanwhile: drop the work, keep everything else.
      quiet = [...flushed, ...quiet];
      consume(...(write.entry.done ?? []));
      return false;
    }
    applyEntry(state, applied);
    onChange();
    return true;
  }

  /** Finish work that changed nothing. Saved with the next step instead of one write each. */
  function consume(...keys: string[]) {
    quiet.push(...keys);
    applyEntry(state, { k: 'step', runId: run().runId, seq: nextSeq(), done: keys });
    onChange();
  }

  async function people(ids: ExternalId[], signal: AbortSignal, needParents = true): Promise<void> {
    const missing = [...new Set(ids)].filter((id) => {
      const known = cache.get(id);
      return known === undefined || (needParents && known?.partial);
    });
    const chunks: ExternalId[][] = [];
    const wd = missing.filter((id) => id.startsWith('wd:'));
    const fs = missing.filter((id) => id.startsWith('fs:'));
    for (let i = 0; i < wd.length; i += 50) chunks.push(wd.slice(i, i + 50));
    for (let i = 0; i < fs.length; i += 5) chunks.push(fs.slice(i, i + 5));
    await Promise.all(chunks.map(async (chunk) => {
      const { people: found } = await io.lookup<{ people: ExternalPerson[] }>({ op: 'people', ids: chunk }, signal);
      for (const p of found) {
        const known = cache.get(p.id);
        if (!known || known.partial || !p.partial) cache.set(p.id, p);
      }
      for (const id of chunk) {
        const known = cache.get(id);
        if (known === undefined) cache.set(id, null);
        // Asked directly and still no parents: that is the answer.
        else if (known?.partial) cache.set(id, { ...known, partial: undefined });
      }
    }));
  }

  const linkedPerson = (ext: ExternalId, ix: FamilyIndex): Person | null => {
    const own = ix.byId.get(personDocId(ext));
    if (own) return own;
    for (const [personId, exts] of state.links) if (exts.has(ext)) return ix.byId.get(personId) ?? null;
    return null;
  };

  /** Someone already in the tree who is clearly this external person, e.g. through another branch. */
  function findDuplicate(p: ExternalPerson, ix: FamilyIndex): Person | null {
    const linked = linkedPerson(p.id, ix);
    if (linked) return linked;
    const candidate = externalCandidate(p);
    if (candidate.birthYear === null && candidate.deathYear === null) return null;
    let best: { person: Person; score: number } | null = null;
    for (const person of ix.byId.values()) {
      const born = yearOf(person.birthDate, person.birthDateText);
      const died = yearOf(person.deathDate, person.deathDateText);
      const near = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a - b) <= 2;
      if (!near(born, candidate.birthYear) && !near(died, candidate.deathYear)) continue;
      // Already identified as someone else in the same source.
      if ([...(state.links.get(person.id) ?? [])].some((ext) => ext.slice(0, 3) === p.id.slice(0, 3))) continue;
      const result = scoreMatch(knownPerson(person, ix), candidate);
      if (decideMatch(result, 0) === 'accept' && (!best || result.score > best.score)) best = { person, score: result.score };
    }
    return best?.person ?? null;
  }

  const wasRemoved = (id: string, ix: FamilyIndex) => state.added.has(id) && !ix.byId.has(id);

  function isDescendant(ix: FamilyIndex, ancestorId: string, personId: string): boolean {
    const queue = [ancestorId];
    const seen = new Set(queue);
    while (queue.length > 0) {
      const id = queue.pop()!;
      if (id === personId) return true;
      for (const child of ix.children.get(id) ?? []) if (!seen.has(child)) { seen.add(child); queue.push(child); }
    }
    return false;
  }

  const atLimit = () => run().adds.length >= run().options.maxPeople;
  const lifeOf = (p: ExternalPerson) => lifeSpan(p.birth?.year, p.death?.year);
  const added = (draft: PersonDraft, life: string, gen: number, decision: Pick<ParentDecision, 'confidence' | 'why'>): AddedPerson => ({
    id: draft.id, name: personName(draft), life, gen, ext: draft.ext, confidence: decision.confidence, why: decision.why,
  });

  /** Follow-up work once a tree person is identified with an external one. */
  function follow(personId: string, p: ExternalPerson, gen: number): WorkItem[] {
    const items: WorkItem[] = [{ kind: 'lineage', personId, gen, ext: p.id }];
    if (p.article || p.image) items.push({ kind: 'story', personId, gen, ext: p.id });
    return items;
  }

  const isArchiveCandidate = (person: Person, ix: FamilyIndex) => {
    const born = yearOf(person.birthDate, person.birthDateText);
    const childYears = (ix.children.get(person.id) ?? []).map((id) => ix.byId.get(id)).map((c) => (c ? yearOf(c.birthDate, c.birthDateText) : null)).filter((y): y is number => y !== null);
    const era = born ?? (childYears.length > 0 ? Math.min(...childYears) - 28 : null);
    if (era === null || era < 1740 || era > 1925) return false;
    const places = [person.birthPlace, person.deathPlace, ...(person.places ?? [])].filter((p): p is string => Boolean(p));
    return places.length > 0 ? places.some((p) => DUTCH_PLACE.test(p)) : DUTCH_NAME.test(person.lastName);
  };

  /** When one source has no parents for someone, see whether another one does. */
  function elsewhere(person: Person, item: WorkItem, ix: FamilyIndex): WorkItem[] {
    const items: WorkItem[] = [];
    if (isArchiveCandidate(person, ix)) items.push({ kind: 'records', personId: person.id, gen: item.gen });
    if (familySearch && item.ext?.startsWith('wd:')) items.push({ kind: 'search', personId: person.id, gen: item.gen });
    return items;
  }

  // ── Search: is this tree person known to a source? ──────────────────────
  async function search(item: WorkItem, signal: AbortSignal) {
    const key = workKey(item);
    const person = index().byId.get(item.personId);
    if (!person || !isSearchable(person)) return consume(key);
    const { people: found } = await io.lookup<{ people: ExternalPerson[] }>({
      op: 'search',
      given: [person.firstName, person.middleName].filter(Boolean).join(' ').slice(0, 120),
      surname: (person.maidenName || person.lastName).slice(0, 120),
      birthYear: yearOf(person.birthDate, person.birthDateText) ?? undefined,
      deathYear: yearOf(person.deathDate, person.deathDateText) ?? undefined,
    }, signal);
    for (const p of found) if (!cache.has(p.id)) cache.set(p.id, p);

    await exclusive(async () => {
      const ix = index();
      const current = ix.byId.get(item.personId);
      if (!current) return consume(key);
      const known = knownPerson(current, ix);
      const accepted: ExternalPerson[] = [];
      const why: string[] = [];
      const reviews: Review[] = [];
      for (const source of ['familysearch', 'wikidata'] as ResearchSourceId[]) {
        const ranked = found
          .filter((p) => p.source === source && !p.legendary && !mayBeLiving(p, null) && !state.rejected.has(`same:${current.id}:${p.id}`))
          .map((p) => ({ p, match: scoreMatch(known, externalCandidate(p)) }))
          .sort((a, b) => b.match.score - a.match.score);
        const [best, second] = ranked;
        if (!best) continue;
        const decision = decideMatch(best.match, second?.match.score ?? 0);
        const reason = `${sourceName(source)}: ${best.match.agreements.join('; ')}`;
        if (decision === 'accept') { accepted.push(best.p); why.push(reason); }
        else if (decision === 'review') {
          reviews.push(reviewSame(current, best.p, item.gen, `The name fits. ${best.match.agreements.join('. ')}.${best.match.conflicts.length ? ` But: ${best.match.conflicts.join('; ')}.` : ' That is not enough to be sure.'}`));
        }
      }
      if (accepted.length === 0 && reviews.length === 0) {
        const more = isArchiveCandidate(current, ix) ? [{ kind: 'records', personId: current.id, gen: item.gen } as WorkItem] : [];
        if (more.length === 0) return consume(key);
        await commit({ entry: { done: [key], todo: more } });
        return;
      }
      const todo = accepted.flatMap((p) => follow(current.id, p, item.gen));
      if (item.gen === 0 && current.id === run().startPersonId) todo.push(...accepted.map((p): WorkItem => ({ kind: 'children', personId: current.id, gen: 0, ext: p.id })));
      if (accepted.length === 0 && isArchiveCandidate(current, ix)) todo.push({ kind: 'records', personId: current.id, gen: item.gen });
      await commit({
        requires: [current.id],
        fill: accepted.slice(0, 1).map((p) => ({ personId: current.id, draft: externalDraft(p, current.id) })),
        entry: {
          done: [key], todo, reviews,
          links: accepted.map((p) => ({ personId: current.id, ext: p.id })),
          geo: collectGeo(accepted),
          feed: accepted.map((p, i): FeedItem => ({ icon: 'link', text: `Found ${personName(current)} in ${sourceName(p.source)}`, personId: current.id, source: p.source, url: p.url, why: why[i] })),
        },
      });
    });
  }

  function reviewSame(person: Person, p: ExternalPerson, gen: number, why: string): Review {
    return {
      id: `same:${person.id}:${p.id}`, kind: 'same', personId: person.id, gen, ext: p.id, source: p.source, name: p.fullName, life: lifeOf(p),
      place: p.birth?.place?.name, url: p.url, why,
    };
  }

  // ── Lineage: add the parents a source gives for an identified person ────
  async function lineage(items: WorkItem[], signal: AbortSignal) {
    await people(items.map((i) => i.ext!), signal);
    const parentIds = items.flatMap((i) => cache.get(i.ext!)?.parents.map((l) => l.id) ?? []);
    await people(parentIds, signal, false);
    for (const item of items) {
      if (signal.aborted) return;
      await exclusive(async () => {
        if (!signal.aborted && !atLimit()) await addParents(item);
      });
    }
  }

  async function addParents(item: WorkItem) {
    const key = workKey(item);
    const ix = index();
    const child = ix.byId.get(item.personId);
    const entry = cache.get(item.ext!);
    if (!child) return consume(key);
    if (!entry || entry.parents.length === 0) {
      const more = (ix.parents.get(child.id)?.length ?? 0) < 2 ? elsewhere(child, item, ix) : [];
      if (more.length > 0) await commit({ entry: { done: [key], todo: more } });
      else consume(key);
      return;
    }
    const childBirth = yearOf(child.birthDate, child.birthDateText) ?? entry.birth?.year ?? null;
    const local = chartParents(ix, child.id);
    const plan = emptyPlan(key);
    const placed: Partial<Record<'father' | 'mother', { id: string; p: ExternalPerson }>> = {};

    for (const role of ['father', 'mother'] as const) {
      const claims = entry.parents.filter((l) => l.role === role).sort((a, b) => strengthRank(a) - strengthRank(b));
      const link = claims[0];
      const p = link ? cache.get(link.id) : null;
      if (!link || !p) continue;
      if (p.legendary || (p.birth?.year ?? childBirth ?? 2000) < EARLIEST_YEAR) {
        plan.feed.push({ icon: 'info', text: `Stopped before ${p.fullName}: too early for reliable records`, personId: child.id });
        continue;
      }
      if (mayBeLiving(p, childBirth === null ? null : childBirth - 12)) continue;
      const decision = decideParent({
        sourceName: sourceName(p.source), childName: personName(child), parentName: p.fullName, link, alternatives: claims.length,
        reciprocal: p.children.some((c) => c.id === entry.id),
        dates: { childBirth, parentBirth: p.birth?.year ?? null, parentDeath: p.death?.year ?? null },
      });
      if (decision.action === 'skip') {
        plan.feed.push({ icon: 'info', text: `Left out ${p.fullName}`, personId: child.id, source: p.source, url: p.url, why: decision.why });
        continue;
      }
      const existingId = local[role === 'father' ? 0 : 1];
      const existing = existingId ? ix.byId.get(existingId) : undefined;
      if (existing) {
        const same = linkedPerson(p.id, ix)?.id === existing.id ? 'same' : sameParent(knownPerson(existing, ix), externalCandidate(p));
        if (same === 'same') {
          placed[role] = { id: existing.id, p };
          plan.identify(existing, p, item.gen + 1);
        } else if (!state.rejected.has(`same:${existing.id}:${p.id}`)) {
          plan.reviews.push(reviewSame(existing, p, item.gen + 1, `Your tree has ${personName(existing)} as the ${role} of ${personName(child)}. ${decision.why}`));
        }
        continue;
      }
      if (decision.action === 'review') {
        const review = reviewParent(child, p, role, item.gen + 1, decision.why);
        if (!state.rejected.has(review.id)) plan.reviews.push(review);
        continue;
      }
      const id = plan.place(child, p, role, item.gen + 1, decision, link, ix);
      if (id) placed[role] = { id, p };
    }

    if (placed.father && placed.mother) plan.marry(placed.father, placed.mother, ix);
    const elder = placed.father ?? placed.mother;
    if (elder && run().options.siblings && item.gen < SIBLING_GENERATIONS && elder.p.children.length > 1) {
      plan.todo.push({ kind: 'children', personId: elder.id, gen: item.gen + 1, ext: elder.p.id });
    }
    await plan.commit([child.id]);
  }

  const strengthRank = (l: ExternalLink) => (l.strength === 'cited' ? 0 : l.strength === 'stated' ? 1 : 2);

  const reviewParent = (child: Person, p: ExternalPerson, role: 'father' | 'mother', gen: number, why: string): Review => ({
    id: `parent:${child.id}:${p.id}`, kind: 'parent', personId: child.id, gen, ext: p.id, source: p.source, name: p.fullName, life: lifeOf(p),
    place: p.birth?.place?.name, url: p.url, role, why,
  });

  /** Collects the writes of one family step. */
  function emptyPlan(...done: string[]) {
    const create: PersonDraft[] = [];
    const relate: RelationshipDraft[] = [];
    const fill: FillDraft[] = [];
    const adds: AddedPerson[] = [];
    const links: { personId: string; ext: ExternalId }[] = [];
    const seenPeople: ExternalPerson[] = [];
    const plan = {
      todo: [] as WorkItem[],
      reviews: [] as Review[],
      feed: [] as FeedItem[],
      create, relate, adds,
      identify(person: Person, p: ExternalPerson, gen: number) {
        plan.todo.push(...follow(person.id, p, gen));
        if (state.links.get(person.id)?.has(p.id)) return;
        links.push({ personId: person.id, ext: p.id });
        fill.push({ personId: person.id, draft: externalDraft(p, person.id) });
        seenPeople.push(p);
      },
      place(child: Person, p: ExternalPerson, role: 'father' | 'mother', gen: number, decision: Pick<ParentDecision, 'confidence' | 'why'>, link: ExternalLink, ix: FamilyIndex): string | null {
        const duplicate = findDuplicate(p, ix);
        if (duplicate && isDescendant(ix, child.id, duplicate.id)) return null;
        const draft = externalDraft(p);
        if (!duplicate && wasRemoved(draft.id, ix)) return null;
        if (duplicate) plan.identify(duplicate, p, gen);
        else {
          // The parent's sex follows from the role when the source leaves it blank.
          create.push(draft.gender === 'unknown' ? { ...draft, gender: role === 'father' ? 'male' : 'female' } : draft);
          adds.push(added(draft, lifeOf(p), gen, decision));
          links.push({ personId: draft.id, ext: p.id });
          plan.todo.push(...follow(draft.id, p, gen));
          seenPeople.push(p);
        }
        const id = duplicate?.id ?? draft.id;
        relate.push({
          id: parentRelId(id, child.id), type: 'parent-child', person1Id: id, person2Id: child.id, pedigree: link.pedigree,
          citations: [externalCitation(p, link.basis)], notes: [decision.why],
        });
        plan.feed.push({ icon: 'person', text: `${duplicate ? 'Connected' : 'Added'} ${p.fullName}, ${role} of ${personName(child)}`, personId: id, source: p.source, url: p.url, why: decision.why });
        for (const f of p.facts) if (f.type === 'Voyage' && f.value) plan.feed.push({ icon: 'voyage', text: `${p.fullName}: ${f.value}`, personId: id, source: p.source, url: p.url });
        return id;
      },
      marry(a: { id: string; p: ExternalPerson }, b: { id: string; p: ExternalPerson }, ix: FamilyIndex) {
        if (a.id === b.id || ix.spouseRel.has(pairKey(a.id, b.id))) return;
        const link = a.p.spouses.find((s) => s.id === b.p.id) ?? b.p.spouses.find((s) => s.id === a.p.id);
        if (!link) return;
        relate.push({
          id: spouseRelId(a.id, b.id), type: 'spouse', person1Id: a.id, person2Id: b.id,
          marriageDateText: link.marriage?.date, marriagePlace: link.marriage?.place?.name.slice(0, 200),
          citations: [externalCitation(a.p, link.basis)], notes: [`${sourceName(a.p.source)} lists ${a.p.fullName} and ${b.p.fullName} as a couple.`],
        });
      },
      commit(requires: string[], extra: Partial<JournalEntry> = {}) {
        const placedIds = [...relate.flatMap((r) => [r.person1Id, r.person2Id]), ...fill.map((f) => f.personId), ...requires];
        const fresh = new Set(create.map((c) => c.id));
        return commit({
          requires: [...new Set(placedIds)].filter((id) => !fresh.has(id)),
          create, relate, fill,
          entry: { done, todo: plan.todo, reviews: plan.reviews, feed: plan.feed, adds, links, rels: relate.map((r) => r.id), geo: collectGeo(seenPeople), ...extra },
        });
      },
    };
    return plan;
  }

  // ── Children: brothers and sisters of the direct line, and the starting person's own family ──
  async function children(item: WorkItem, signal: AbortSignal) {
    const key = workKey(item);
    await people([item.ext!], signal);
    const parent = cache.get(item.ext!);
    if (!parent) return consume(key);
    const withSpouses = item.gen === 0;
    const childLinks = parent.children.slice(0, MAX_CHILDREN);
    await people([...childLinks, ...(withSpouses ? parent.spouses : [])].map((l) => l.id), signal, false);

    if (withSpouses) {
      for (const link of parent.spouses) {
        if (signal.aborted) return;
        await exclusive(() => addSpouse(item, parent, link));
      }
    }
    for (const link of childLinks) {
      if (signal.aborted) return;
      const complete = await exclusive(async () => {
        if (atLimit()) return false;
        await addChild(item, parent, link);
        return true;
      });
      if (!complete) return;
    }
    consume(key);
  }

  async function addSpouse(item: WorkItem, person: ExternalPerson, link: ExternalLink) {
    const ix = index();
    const local = ix.byId.get(item.personId);
    const p = cache.get(link.id);
    if (!local || !p || p.legendary || link.strength === 'disputed' || mayBeLiving(p, null) || linkedPerson(p.id, ix)) return;
    const recorded = (ix.spouses.get(local.id) ?? []).map((id) => ix.byId.get(id)).filter((s): s is Person => Boolean(s));
    const plan = emptyPlan();
    const match = recorded.find((s) => sameParent(knownPerson(s, ix), externalCandidate(p)) === 'same');
    if (match) {
      plan.identify(match, p, item.gen);
      plan.todo = plan.todo.filter((w) => w.kind === 'story');
      await plan.commit([local.id]);
      return;
    }
    const draft = externalDraft(p);
    if (atLimit() || wasRemoved(draft.id, ix) || findDuplicate(p, ix)) return;
    const why = `${sourceName(p.source)} lists ${p.fullName} as a spouse of ${personName(local)}${link.basis ? `, citing ${link.basis}` : ''}.`;
    plan.create.push(draft);
    plan.adds.push(added(draft, lifeOf(p), item.gen, { confidence: link.strength === 'cited' ? 'strong' : 'fair', why }));
    plan.relate.push({
      id: spouseRelId(local.id, draft.id), type: 'spouse', person1Id: local.id, person2Id: draft.id,
      marriageDateText: link.marriage?.date, marriagePlace: link.marriage?.place?.name.slice(0, 200), citations: [externalCitation(person, link.basis)], notes: [why],
    });
    plan.todo.push(...follow(draft.id, p, item.gen).filter((w) => w.kind === 'story'));
    plan.feed.push({ icon: 'person', text: `Added ${p.fullName}, spouse of ${personName(local)}`, personId: draft.id, source: p.source, url: p.url, why });
    await plan.commit([local.id], { links: [{ personId: draft.id, ext: p.id }], geo: collectGeo([p]) });
  }

  async function addChild(item: WorkItem, parent: ExternalPerson, link: ExternalLink) {
    const ix = index();
    const local = ix.byId.get(item.personId);
    const p = cache.get(link.id);
    if (!local || !p || p.legendary || mayBeLiving(p, null) || linkedPerson(p.id, ix)) return;
    // The child's own entry has to name this parent, without doubt.
    const claim = p.parents.find((l) => l.id === parent.id);
    if (!claim || claim.strength === 'disputed') return;
    const childBirth = p.birth?.year ?? null;
    const role = claim.role === 'mother' ? 'mother' : 'father';
    if (checkParent({ childBirth, parentBirth: yearOf(local.birthDate, local.birthDateText), parentDeath: yearOf(local.deathDate, local.deathDateText), role }).verdict !== 'ok') return;
    const known = (ix.children.get(local.id) ?? []).map((id) => ix.byId.get(id)).filter((c): c is Person => Boolean(c));
    const twin = known.find((c) => {
      const born = yearOf(c.birthDate, c.birthDateText);
      return sameRelative(personName(c), `${p.given.split(' ')[0]} ${p.surname}`) && (born === null || childBirth === null || Math.abs(born - childBirth) <= 2);
    });
    const draft = externalDraft(p);
    if (twin || wasRemoved(draft.id, ix) || findDuplicate(p, ix)) return;
    const why = `${sourceName(p.source)} names ${parent.fullName} as the ${role} of ${p.fullName}${claim.basis ? `, citing ${claim.basis}` : ''}.`;
    const plan = emptyPlan();
    plan.create.push(draft);
    plan.adds.push(added(draft, lifeOf(p), item.gen - 1, { confidence: claim.strength === 'cited' ? 'strong' : 'good', why }));
    plan.relate.push({ id: parentRelId(local.id, draft.id), type: 'parent-child', person1Id: local.id, person2Id: draft.id, pedigree: claim.pedigree, citations: [externalCitation(p, claim.basis)], notes: [why] });
    const other = p.parents.find((l) => l.id !== parent.id && l.role !== claim.role && l.strength !== 'disputed');
    const otherLocal = other ? linkedPerson(other.id, ix) : null;
    if (other && otherLocal && otherLocal.id !== local.id) {
      plan.relate.push({
        id: parentRelId(otherLocal.id, draft.id), type: 'parent-child', person1Id: otherLocal.id, person2Id: draft.id, pedigree: other.pedigree,
        citations: [externalCitation(p, other.basis)], notes: [`${sourceName(p.source)} names ${personName(otherLocal)} as the ${other.role} of ${p.fullName}.`],
      });
    }
    plan.todo.push(...follow(draft.id, p, item.gen).filter((w) => w.kind === 'story'));
    plan.feed.push({ icon: 'person', text: `Added ${p.fullName}, child of ${personName(local)}`, personId: draft.id, source: p.source, url: p.url, why });
    await plan.commit([local.id], { links: [{ personId: draft.id, ext: p.id }], geo: collectGeo([p]) });
  }

  // ── Records: original Dutch and Belgian registers ───────────────────────
  async function records(item: WorkItem, signal: AbortSignal) {
    const key = workKey(item);
    const ix = index();
    const person = ix.byId.get(item.personId);
    if (!person || !isSearchable(person)) return consume(key);
    const born = yearOf(person.birthDate, person.birthDateText);
    const died = yearOf(person.deathDate, person.deathDateText);

    for (const partner of partnersOf(person, ix)) {
      if (!isSearchable(partner)) continue;
      const [groom, bride] = person.gender === 'female' || partner.gender === 'male' ? [partner, person] : [person, partner];
      const range = marriageYears(groom, bride, ix);
      if (!range) continue;
      const { records: found } = await io.lookup<{ records: ArchiveRecord[] }>({
        op: 'marriages', from: range[0], to: range[1],
        groom: { given: groom.firstName.slice(0, 120), surname: groom.lastName.slice(0, 120) },
        bride: { given: bride.firstName.slice(0, 120), surname: (bride.maidenName || bride.lastName).slice(0, 120) },
      }, signal);
      const fitting = found.filter((r) => agesFit(groom, side(r, 'groom')) && agesFit(bride, side(r, 'bride')));
      if (fitting.length !== 1) continue;
      await exclusive(async () => {
        if (!atLimit()) await addMarriage(item, fitting[0], groom.id, bride.id);
      });
      return;
    }

    if (born !== null && (ix.parents.get(person.id)?.length ?? 0) === 0) {
      const { records: found } = await io.lookup<{ records: ArchiveRecord[] }>({
        op: 'births', child: { given: person.firstName.slice(0, 120), surname: (person.maidenName || person.lastName).slice(0, 120) },
        from: /^(ABT|EST|CAL|BET)/.test(person.birthDateText ?? '') ? born - 2 : born, to: /^(ABT|EST|CAL|BET)/.test(person.birthDateText ?? '') ? born + 2 : born,
        place: person.birthPlace?.split(',')[0].trim().slice(0, 120) || undefined,
      }, signal);
      if (found.length === 1 && (died === null || died >= born)) {
        await exclusive(async () => {
          if (atLimit()) return;
          if (!(await commit({ requires: [item.personId], fill: recordFill(found[0], item.personId, 'child'), entry: {} }))) return consume(key);
          await addRecordParents(found[0], item.personId, 'child', 'father', 'mother', item.gen, [key]);
        });
        return;
      }
    }
    consume(key);
  }

  const side = (record: ArchiveRecord, role: RecordPerson['role']) => record.people.find((p) => p.role === role);

  function partnersOf(person: Person, ix: FamilyIndex): Person[] {
    const ids = new Set(ix.spouses.get(person.id) ?? []);
    for (const childId of ix.children.get(person.id) ?? []) for (const parent of ix.parents.get(childId) ?? []) if (parent.id !== person.id) ids.add(parent.id);
    return [...ids].map((id) => ix.byId.get(id)).filter((p): p is Person => Boolean(p)).slice(0, 3);
  }

  function marriageYears(groom: Person, bride: Person, ix: FamilyIndex): [number, number] | null {
    const births = [groom, bride].map((p) => yearOf(p.birthDate, p.birthDateText)).filter((y): y is number => y !== null);
    const shared = (ix.children.get(groom.id) ?? []).filter((id) => ix.children.get(bride.id)?.includes(id))
      .map((id) => ix.byId.get(id)).map((c) => (c ? yearOf(c.birthDate, c.birthDateText) : null)).filter((y): y is number => y !== null);
    if (births.length === 0 && shared.length === 0) return null;
    const from = Math.max(births.length > 0 ? Math.max(...births) + 15 : 0, shared.length > 0 ? Math.min(...shared) - 28 : 0);
    const to = shared.length > 0 ? Math.min(...shared) + 3 : Math.min(...births) + 60;
    return from <= to ? [from, to] : null;
  }

  const agesFit = (person: Person, inRecord: RecordPerson | undefined) => {
    const born = yearOf(person.birthDate, person.birthDateText);
    return born === null || inRecord?.birthYear === undefined || Math.abs(born - inRecord.birthYear) <= 3;
  };

  const recordTitle = (record: ArchiveRecord) => `${record.kind === 'birth' ? 'birth' : 'marriage'} record${record.date ? ` of ${record.date}` : ''}${record.place ? ` in ${record.place}` : ''}`;

  const recordFill = (record: ArchiveRecord, personId: string, role: RecordPerson['role']): FillDraft[] => {
    const inRecord = side(record, role);
    return inRecord ? [{ personId, draft: { ...recordDraft(record, inRecord), extra: [] } }] : [];
  };

  async function addMarriage(item: WorkItem, record: ArchiveRecord, groomId: string, brideId: string) {
    const relate: RelationshipDraft[] = index().spouseRel.has(pairKey(groomId, brideId)) ? [] : [{
      id: spouseRelId(groomId, brideId), type: 'spouse', person1Id: groomId, person2Id: brideId, marriageDateText: record.date, marriagePlace: record.place?.slice(0, 200),
      citations: [recordCitation(record)], notes: [`The ${recordTitle(record)} names both as bride and groom.`],
    }];
    const kept = await commit({
      requires: [groomId, brideId], relate, fill: [...recordFill(record, groomId, 'groom'), ...recordFill(record, brideId, 'bride')], entry: { rels: relate.map((r) => r.id) },
    });
    if (!kept) return consume(workKey(item));
    await addRecordParents(record, groomId, 'groom', 'groomFather', 'groomMother', item.gen, []);
    await addRecordParents(record, brideId, 'bride', 'brideFather', 'brideMother', item.gen, [workKey(item), `records:${groomId}`, `records:${brideId}`]);
  }

  /** Add the parents a register names for one person, and fill in what it says about the person. */
  async function addRecordParents(
    record: ArchiveRecord, personId: string, self: RecordPerson['role'], fatherRole: RecordPerson['role'], motherRole: RecordPerson['role'],
    gen: number, done: string[]
  ) {
    const ix = index();
    const person = ix.byId.get(personId);
    if (!person) { consume(...done); return; }
    const inRecord = side(record, self);
    const citation = recordCitation(record);
    const local = chartParents(ix, person.id);
    const childBirth = yearOf(person.birthDate, person.birthDateText) ?? inRecord?.birthYear ?? null;
    const create: PersonDraft[] = [];
    const relate: RelationshipDraft[] = [];
    const adds: AddedPerson[] = [];
    const feed: FeedItem[] = [];
    const what = recordTitle(record);
    const parentIds: string[] = [];
    for (const [i, role] of ([fatherRole, motherRole] as const).entries()) {
      const parent = side(record, role);
      if (!isNamed(parent)) continue;
      if (local[i]) { parentIds.push(local[i]); continue; }
      if (checkParent({ childBirth, parentBirth: parent.birthYear ?? null, parentDeath: null, role: i === 0 ? 'father' : 'mother' }).verdict === 'impossible') continue;
      const draft = recordDraft(record, parent);
      if (wasRemoved(draft.id, ix)) continue;
      const word = i === 0 ? 'father' : 'mother';
      const why = `The ${what} names ${personName(draft)} as the ${word} of ${personName(person)} (${record.archive}).`;
      if (!ix.byId.has(draft.id)) {
        create.push(draft);
        adds.push(added(draft, lifeSpan(parent.birthYear, null), gen + 1, { confidence: 'strong', why }));
      }
      parentIds.push(draft.id);
      relate.push({ id: parentRelId(draft.id, person.id), type: 'parent-child', person1Id: draft.id, person2Id: person.id, citations: [citation], notes: [why] });
      feed.push({ icon: 'record', text: `Added ${personName(draft)}, ${word} of ${personName(person)}, from an original register`, personId: draft.id, source: 'openarchives', url: record.url, why });
    }
    // One marriage record per couple: queue it on a single parent.
    const next = parentIds[0];
    const nextPerson = next ? ix.byId.get(next) : undefined;
    const todo: WorkItem[] = next && (childBirth ?? 0) > 1770 && (!nextPerson || (ix.parents.get(next)?.length ?? 0) < 2) ? [{ kind: 'records', personId: next, gen: gen + 1 }] : [];
    const fresh = new Set(create.map((c) => c.id));
    await commit({
      requires: [...new Set([person.id, ...relate.flatMap((r) => [r.person1Id, r.person2Id])])].filter((id) => !fresh.has(id)),
      create, relate, entry: { done, todo, adds, feed, rels: relate.map((r) => r.id) },
    });
  }

  // ── Story: biography and portrait ───────────────────────────────────────
  async function story(item: WorkItem, signal: AbortSignal) {
    const key = workKey(item);
    await people([item.ext!], signal, false);
    const p = cache.get(item.ext!);
    const person = index().byId.get(item.personId);
    if (!p || !person) return consume(key);
    const [bio, photo] = await Promise.all([
      p.article && !person.bio ? io.lookup<{ biography: Biography | null }>({ op: 'biography', title: p.article }, signal).then((r) => r.biography) : null,
      p.image && !person.profilePhotoUrl ? io.lookup<{ photo: LicensedPhoto | null }>({ op: 'photo', file: p.image }, signal).then((r) => r.photo) : null,
    ]);
    const stored = photo ? await io.storePhoto(person.id, p.id, photo, signal) : null;
    if (!bio && !stored) return consume(key);
    const citations: PersonCitation[] = [];
    if (bio) citations.push({ sourceId: 'research-wikipedia', sourceTitle: 'Wikipedia', page: bio.title, url: bio.url, quality: '1' });
    if (stored && photo) citations.push({ sourceId: 'research-commons', sourceTitle: 'Wikimedia Commons', page: photo.file.slice(0, 300), url: photo.pageUrl, notes: [`Image by ${photo.author}, ${photo.license}`] });
    const name = personName(person);
    await commit({
      requires: [person.id],
      fill: [{
        personId: person.id,
        draft: { citations, bio: bio ? `${bio.text}\n\nFrom Wikipedia, ${bio.license}: ${bio.url}`.slice(0, 2000) : undefined },
        photo: stored && photo ? { ...stored, caption: `${photo.author}, ${photo.license}, via Wikimedia Commons` } : undefined,
      }],
      entry: {
        done: [key],
        photos: stored ? [{ personId: person.id, photoId: stored.photoId, path: stored.path }] : [],
        feed: [{
          icon: stored ? 'photo' : 'story', personId: person.id, source: stored ? 'commons' : 'wikipedia', url: stored ? photo?.pageUrl : bio?.url,
          text: stored && bio ? `Found a portrait and life story for ${name}` : stored ? `Found a portrait of ${name}` : `Added a life story for ${name}`,
        }],
      },
    });
  }

  // ── Scheduling ──────────────────────────────────────────────────────────
  const isBlocked = (w: WorkItem) => failed.has(workKey(w)) || (w.kind !== 'story' && w.kind !== 'search' && atLimit()) || (w.kind !== 'story' && w.gen >= run().options.maxGenerations);

  function describe(w: WorkItem): string {
    const person = index().byId.get(w.personId);
    const name = person ? personName(person) : 'an ancestor';
    if (w.kind === 'search') return `Looking for ${name}`;
    if (w.kind === 'lineage') return `Tracing the parents of ${name}`;
    if (w.kind === 'children') return `Finding the children of ${name}`;
    if (w.kind === 'records') return `Searching registers for ${name}`;
    return `Reading about ${name}`;
  }

  function pump() {
    if (!running) return;
    const ready = run().pending.filter((w) => !inFlight.has(workKey(w)) && !isBlocked(w)).sort((a, b) => a.gen - b.gen);
    for (const lane of Object.keys(LANE_WIDTH) as Lane[]) {
      while (active[lane] < LANE_WIDTH[lane]) {
        const at = ready.findIndex((w) => LANE[w.kind] === lane);
        if (at < 0) break;
        const first = ready[at];
        const batch = first.kind === 'lineage' ? ready.filter((w) => w.kind === 'lineage' && w.gen === first.gen).slice(0, LINEAGE_BATCH) : [first];
        for (const w of batch) ready.splice(ready.indexOf(w), 1);
        void work(lane, batch);
      }
    }
    const busy = Object.values(active).some((n) => n > 0);
    if (!busy) void finish();
    onChange();
  }

  async function work(lane: Lane, items: WorkItem[]) {
    const signal = abort.signal;
    active[lane]++;
    for (const w of items) inFlight.set(workKey(w), describe(w));
    try {
      const [item] = items;
      if (item.kind === 'search') await search(item, signal);
      else if (item.kind === 'lineage') await lineage(items, signal);
      else if (item.kind === 'children') await children(item, signal);
      else if (item.kind === 'records') await records(item, signal);
      else await story(item, signal);
    } catch (error) {
      if (!signal.aborted) {
        if (isLookupFailure(error)) {
          const n = Math.max(...items.map((w) => attempts.get(workKey(w)) ?? 0));
          for (const w of items) attempts.set(workKey(w), n + 1);
          if (n >= RETRY_MS.length) for (const w of items) failed.add(workKey(w));
          else await io.wait(RETRY_MS[n], signal).catch(() => undefined);
        } else stop(error);
      }
    } finally {
      active[lane]--;
      for (const w of items) inFlight.delete(workKey(w));
      pump();
    }
  }

  function stop(error?: unknown) {
    if (!running) return;
    running = false;
    abort.abort();
    const waiting = finished;
    finished = null;
    if (error) waiting?.reject(error);
    else waiting?.resolve();
    onChange();
  }

  let finishing = false;
  async function finish() {
    if (!running || finishing) return;
    finishing = true;
    try {
      await exclusive(() => commit({ entry: { state: 'finished' } }));
      stop();
    } catch (error) {
      stop(error);
    } finally {
      finishing = false;
    }
  }

  function go(): Promise<void> {
    abort = new AbortController();
    running = true;
    attempts.clear();
    failed.clear();
    const done = new Promise<void>((resolve, reject) => { finished = { resolve, reject }; });
    pump();
    return done;
  }

  return {
    async start(startPersonId, options) {
      const ix = index();
      if (!ix.byId.has(startPersonId)) throw new ResearchError('person-missing', 'That person is no longer in the tree.');
      const seeds = findSeeds(ix, startPersonId);
      if (seeds.length === 0) {
        throw new ResearchError('no-ancestor', 'Research starts from someone who has died, because living people are never looked up. Add a parent, grandparent, or great-grandparent who has died, with a birth or death year.');
      }
      const todo = seeds.flatMap(({ id, gen }): WorkItem[] => {
        const known = [...(state.links.get(id) ?? [])].filter((ext) => /^(wd|fs):/.test(ext));
        return known.length > 0 ? known.flatMap((ext) => [{ kind: 'lineage' as const, personId: id, gen, ext }, { kind: 'story' as const, personId: id, gen, ext }]) : [{ kind: 'search', personId: id, gen }];
      });
      const entry: JournalEntry = { k: 'start', runId: `run-${io.now().toString(36)}`, seq: nextSeq(), userId, startPersonId, options, state: 'running', todo };
      const applied = await io.commit({ requires: [startPersonId], create: [], relate: [], fill: [], entry });
      if (!applied) throw new ResearchError('person-missing', 'That person is no longer in the tree.');
      applyEntry(state, applied);
      await go();
    },
    async resume(more) {
      if (running) return;
      const options = { ...run().options, ...more };
      if (more || run().state !== 'running') await exclusive(() => commit({ entry: { state: 'running', options } }));
      await go();
    },
    async pause() {
      const wasRunning = running;
      stop();
      if (wasRunning || run().state === 'running') await exclusive(() => commit({ entry: { state: 'paused' } }));
    },
    async resolve(reviewId, accepted) {
      const review = run().reviews.find((r) => r.id === reviewId);
      if (!review) return;
      const resolved = [{ id: reviewId, accepted }];
      if (!accepted) {
        await exclusive(() => commit({ entry: { resolved } }));
        return;
      }
      if (!cache.get(review.ext)) await people([review.ext], new AbortController().signal, false);
      await exclusive(async () => {
        const ix = index();
        const person = ix.byId.get(review.personId);
        const p = cache.get(review.ext);
        if (!person || !p) { await commit({ entry: { resolved } }); return; }
        const plan = emptyPlan();
        if (review.kind === 'same') {
          plan.identify(person, p, review.gen);
          plan.feed.push({ icon: 'link', text: `You confirmed ${personName(person)} in ${sourceName(p.source)}`, personId: person.id, source: p.source, url: p.url });
        } else {
          const role = review.role === 'mother' ? 'mother' : 'father';
          if (chartParents(ix, person.id)[role === 'father' ? 0 : 1]) { await commit({ entry: { resolved } }); return; }
          plan.place(person, p, role, review.gen, { confidence: 'good', why: `${review.why} You confirmed this link.` }, { id: p.id, role, strength: 'stated' }, ix);
        }
        await plan.commit([person.id], { resolved });
      });
      if (running) pump();
    },
    dispose: () => stop(),
    isRunning: () => running,
    activity: () => [...new Set(inFlight.values())],
    failures: () => failed.size,
  };
}

const isLookupFailure = (error: unknown): boolean => error instanceof LookupError || error instanceof TypeError;

/** A source did not answer; the work stays queued. */
export class LookupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LookupError';
  }
}

/**
 * Who to research first: the nearest people on the direct line above (and
 * including) the starting person who can be looked up. People with a missing
 * parent come first when the line is longer than the limit.
 */
export function findSeeds(index: FamilyIndex, startId: string, now = new Date()): { id: string; gen: number }[] {
  const seen = new Set([startId]);
  const line: { id: string; gen: number }[] = [];
  let level = [startId];
  for (let gen = 0; level.length > 0 && gen < 40; gen++) {
    const next: string[] = [];
    for (const id of level) {
      const person = index.byId.get(id);
      if (person && isSearchable(person, now)) line.push({ id, gen });
      for (const parent of index.parents.get(id) ?? []) {
        if (!seen.has(parent.id)) { seen.add(parent.id); next.push(parent.id); }
      }
    }
    level = next;
  }
  if (line.length <= MAX_SEEDS) return line;
  const open = line.filter(({ id }) => (index.parents.get(id)?.length ?? 0) < 2);
  const rest = line.filter(({ id }) => (index.parents.get(id)?.length ?? 0) >= 2);
  return [...open, ...rest].slice(0, MAX_SEEDS);
}
