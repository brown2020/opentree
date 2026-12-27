import type { ExternalId, LinkRole, ResearchSourceId } from './types';
import type { Confidence } from './plausibility';

/**
 * The research journal: an append-only log of everything a research run did.
 * Each entry is committed in the same transaction as the changes it
 * describes, so replaying the log always gives the true state. That one
 * property provides resuming after a reload, review, and undo.
 */

export interface RunOptions {
  /** Stop after adding this many people. */
  maxPeople: number;
  maxGenerations: number;
  /** Also add brothers and sisters of the nearest generations. */
  siblings: boolean;
}

export type WorkKind = 'search' | 'lineage' | 'children' | 'records' | 'story';

/** One unit of research still to do. `gen` is generations above the starting person. */
export interface WorkItem {
  kind: WorkKind;
  personId: string;
  gen: number;
  ext?: ExternalId;
}

export const workKey = (w: Pick<WorkItem, 'kind' | 'personId' | 'ext'>) => `${w.kind}:${w.personId}${w.ext ? `:${w.ext}` : ''}`;

export interface AddedPerson {
  id: string;
  name: string;
  life: string;
  gen: number;
  ext: ExternalId;
  confidence: Confidence;
  why: string;
}

/** Fields research filled in, with a fingerprint of the value it wrote, so undo never removes a later edit. */
export interface FilledPerson { id: string; set: Record<string, string>; facts: string[]; citations: string[] }

/** A file kept with a person, as a photo unless it says otherwise. */
export interface StoredPhoto { personId: string; photoId: string; path: string; folder?: 'documents' }

export interface Review {
  id: string;
  /** `same`: is this tree person the external one? `parent`: should this parent be added? */
  kind: 'same' | 'parent';
  personId: string;
  gen: number;
  ext: ExternalId;
  source: ResearchSourceId;
  name: string;
  life: string;
  place?: string;
  url: string;
  role?: LinkRole;
  why: string;
}

export interface FeedItem {
  icon: 'person' | 'link' | 'record' | 'photo' | 'story' | 'voyage' | 'info';
  text: string;
  personId?: string;
  source?: ResearchSourceId;
  url?: string;
  why?: string;
}

export interface JournalEntry {
  runId: string;
  seq: number;
  k: 'start' | 'step' | 'undone';
  userId?: string;
  startPersonId?: string;
  options?: RunOptions;
  state?: 'running' | 'paused' | 'finished';
  done?: string[];
  todo?: WorkItem[];
  adds?: AddedPerson[];
  rels?: string[];
  fills?: FilledPerson[];
  links?: { personId: string; ext: ExternalId }[];
  photos?: StoredPhoto[];
  reviews?: Review[];
  resolved?: { id: string; accepted: boolean }[];
  feed?: FeedItem[];
  /** Coordinates of places found, for the migration map. */
  geo?: Record<string, [number, number]>;
}

export interface RunState {
  runId: string;
  startPersonId: string;
  startedBy?: string;
  startedAt: number;
  options: RunOptions;
  state: 'running' | 'paused' | 'finished';
  undone: boolean;
  /** Work not finished yet, nearest generation first. */
  pending: WorkItem[];
  seen: Set<string>;
  adds: AddedPerson[];
  rels: string[];
  fills: FilledPerson[];
  photos: StoredPhoto[];
  reviews: Review[];
  feed: (FeedItem & { at: number })[];
}

export interface ResearchState {
  /** Newest last. Undone runs are kept only for their rejections. */
  runs: RunState[];
  latest: RunState | null;
  /** External identities confirmed for tree people, across runs. */
  links: Map<string, Set<ExternalId>>;
  /** Review ids the user turned down. Never asked again. */
  rejected: Set<string>;
  /** People research added at some point and has not undone. Missing from the tree means the user removed them. */
  added: Map<string, AddedPerson>;
  geo: Map<string, [number, number]>;
}

export const DEFAULT_OPTIONS: RunOptions = { maxPeople: 300, maxGenerations: 12, siblings: true };

const emptyRun = (runId: string): RunState => ({
  runId, startPersonId: '', startedAt: 0, options: DEFAULT_OPTIONS, state: 'running', undone: false,
  pending: [], seen: new Set(), adds: [], rels: [], fills: [], photos: [], reviews: [], feed: [],
});

export function emptyResearch(): ResearchState {
  return { runs: [], latest: null, links: new Map(), rejected: new Set(), added: new Map(), geo: new Map() };
}

/** Apply one entry in place. Entries of a run must arrive in `seq` order. */
export function applyEntry(state: ResearchState, entry: JournalEntry): void {
  let run = state.runs.find((r) => r.runId === entry.runId);
  if (!run) {
    run = emptyRun(entry.runId);
    state.runs.push(run);
  }
  state.latest = state.runs[state.runs.length - 1];
  if (entry.k === 'start') {
    run.startPersonId = entry.startPersonId ?? '';
    run.startedBy = entry.userId;
    run.startedAt = entry.seq;
  }
  if (entry.options) run.options = entry.options;
  if (entry.state) run.state = entry.state;
  if (entry.k === 'undone') {
    run.undone = true;
    run.state = 'finished';
    run.pending = [];
    run.reviews = [];
    for (const add of run.adds) state.added.delete(add.id);
    const undoneIds = new Set(run.adds.map((a) => a.id));
    for (const id of undoneIds) state.links.delete(id);
    return;
  }

  const done = new Set(entry.done);
  if (done.size > 0) run.pending = run.pending.filter((w) => !done.has(workKey(w)));
  for (const key of done) run.seen.add(key);
  for (const item of entry.todo ?? []) {
    const key = workKey(item);
    if (run.seen.has(key)) continue;
    run.seen.add(key);
    run.pending.push(item);
  }
  for (const add of entry.adds ?? []) {
    run.adds.push(add);
    state.added.set(add.id, add);
  }
  run.rels.push(...(entry.rels ?? []));
  run.fills.push(...(entry.fills ?? []));
  run.photos.push(...(entry.photos ?? []));
  for (const { personId, ext } of entry.links ?? []) {
    const known = state.links.get(personId) ?? new Set();
    known.add(ext);
    state.links.set(personId, known);
  }
  for (const review of entry.reviews ?? []) {
    if (!state.rejected.has(review.id) && !run.reviews.some((r) => r.id === review.id)) run.reviews.push(review);
  }
  for (const { id, accepted } of entry.resolved ?? []) {
    run.reviews = run.reviews.filter((r) => r.id !== id);
    if (!accepted) state.rejected.add(id);
  }
  for (const item of entry.feed ?? []) run.feed.push({ ...item, at: entry.seq });
  for (const [place, point] of Object.entries(entry.geo ?? {})) state.geo.set(place, point);
}

export function foldJournal(entries: JournalEntry[]): ResearchState {
  const state = emptyResearch();
  for (const entry of [...entries].sort((a, b) => a.seq - b.seq)) applyEntry(state, entry);
  return state;
}

/** Short fingerprint of a stored value (FNV-1a), enough to notice that it was edited. */
export function fingerprint(value: unknown): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value) ?? '';
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}
