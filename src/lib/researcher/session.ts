'use client';

import { collection, doc, getDoc, onSnapshot, query, serverTimestamp, setDoc, Timestamp, where, type Unsubscribe } from 'firebase/firestore';
import { create } from 'zustand';
import { authFetch, readApi } from '@/lib/api/authFetch';
import { db } from '@/lib/firebase/config';
import { toPerson } from '@/lib/firebase/personRecords';
import { createFirestoreIO, createTreeCopy, undoRun, type ResearchContext, type TreeCopyHandle, type UndoResult } from '@/lib/research/firestoreIO';
import { createRecords, journalDocId } from '@/lib/research/treeRecords';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import { useTreeStore } from '@/lib/stores/treeStore';
import type { Person, Relationship } from '@/lib/types';
import type { ResearchDepth } from './config';
import { findingStep } from './findings';
import { foldResearcher, isActive, type Lead, type ResearcherState } from './journal';
import type { AiEntry, RunView } from './types';

/**
 * The page's window on the AI researcher. The research itself happens on the
 * server; this listens to the journal, brings new people into the open tree,
 * and carries the family's decisions back.
 */

export interface ResearcherSettings {
  enabled: boolean;
  reason: string | null;
  testModel: boolean;
  depths: ResearchDepth[];
}

export interface ResearcherView {
  data: ResearcherState | null;
  busy: 'starting' | 'pausing' | 'resuming' | 'stopping' | 'undoing' | null;
  error: string | null;
  undo: { done: number; total: number } | null;
  undone: UndoResult | null;
}

interface ResearcherStore { views: Record<string, ResearcherView>; settings: ResearcherSettings | null; /** Someone just added, offered as the place to start. */ startWith: string | null }
export const useResearcherStore = create<ResearcherStore>(() => ({ views: {}, settings: null, startWith: null }));

interface Session {
  ctx: ResearchContext;
  tree: TreeCopyHandle;
  stop: Unsubscribe;
  timer: ReturnType<typeof setInterval>;
}
const sessions = new Map<string, Session>();
const EMPTY: ResearcherView = { data: null, busy: null, error: null, undo: null, undone: null };
const { journalData } = createRecords(Timestamp);

const update = (treeId: string, change: Partial<ResearcherView>) =>
  useResearcherStore.setState((s) => ({ views: { ...s.views, [treeId]: { ...(s.views[treeId] ?? EMPTY), ...change } } }));

const refreshCredits = () => useCreditsStore.getState().refresh();

const messageOf = (error: unknown) => (error instanceof Error && !('code' in error) ? error.message : 'That could not be saved. Check your connection and try again.');

export async function loadResearcherSettings(): Promise<void> {
  const result = await readApi<ResearcherSettings>(await authFetch('/api/ai/researcher'));
  useResearcherStore.setState({ settings: result.ok ? result.data : { enabled: false, reason: result.message, testModel: false, depths: [] } });
}

async function request(body: Record<string, unknown>): Promise<void> {
  const result = await readApi<object>(await authFetch('/api/ai/researcher', { method: 'POST', body: JSON.stringify(body) }));
  if (!result.ok) throw new Error(result.message);
}

/** A worker that has not been heard from for this long may have been lost. */
const QUIET_MS = 100_000;

/** Follow the AI researcher's work on a tree while the app is open. */
export function openResearcher(ctx: ResearchContext): void {
  const { treeId } = ctx;
  if (sessions.has(treeId)) return;
  const { persons, relationships } = useTreeStore.getState();
  const tree = createTreeCopy(ctx, { persons, relationships });
  const loaded = new Set<string>();
  let first = true;
  const stop = onSnapshot(query(collection(db, 'trees', treeId, 'activity'), where('type', 'in', ['ai-research', 'ai-research-run'])), (snapshot) => {
    const docs = snapshot.docs.map((d) => d.data());
    const entries = docs.filter((d) => d.type === 'ai-research') as unknown as AiEntry[];
    const data = foldResearcher(entries, docs.filter((d) => d.type === 'ai-research-run') as unknown as RunView[]);
    const before = useResearcherStore.getState().views[treeId]?.data?.view;
    update(treeId, { data });
    // Unused credits come back when a run ends or is paused.
    if (isActive(before) && !isActive(data.view)) void refreshCredits();
    const changes = snapshot.docChanges().filter((c) => c.type === 'added' && !c.doc.metadata.hasPendingWrites).map((c) => c.doc.data() as unknown as AiEntry).filter((e) => e.k === 'step');
    // The tree was loaded a moment ago; only people added in between can be missing from it.
    const have = first ? new Set(tree.get().persons.map((p) => p.id)) : null;
    const fresh = have ? changes.filter((e) => e.runId === data.run?.runId && isActive(data.view) && e.adds?.some((a) => !have.has(a.id))) : changes;
    first = false;
    void bringIn(treeId, tree, fresh, loaded);
  }, () => update(treeId, { error: 'The AI researcher’s progress cannot be shown just now. Reload the page to try again.' }));
  const timer = setInterval(() => {
    const view = useResearcherStore.getState().views[treeId]?.data?.view;
    if (view && isActive(view) && document.visibilityState === 'visible' && Date.now() - view.beatAt > QUIET_MS) void request({ action: 'wake', treeId }).catch(() => undefined);
  }, 45_000);
  sessions.set(treeId, { ctx, tree, stop, timer });
}

/** Load what the server just wrote into the open tree. */
async function bringIn(treeId: string, tree: TreeCopyHandle, entries: AiEntry[], loaded: Set<string>): Promise<void> {
  const relIds = [...new Set(entries.flatMap((e) => e.rels ?? []))].filter((id) => !loaded.has(id));
  const personIds = [...new Set(entries.flatMap((e) => [...(e.adds ?? []).map((a) => a.id), ...(e.fills ?? []).map((f) => f.id)]))];
  if (relIds.length + personIds.length === 0) return;
  relIds.forEach((id) => loaded.add(id));
  try {
    const [people, rels] = await Promise.all([
      Promise.all(personIds.map(async (id) => {
        const ref = doc(db, 'trees', treeId, 'persons', id);
        const [person, profile] = await Promise.all([getDoc(ref), getDoc(doc(ref, 'restricted', 'profile'))]);
        return person.exists() ? toPerson(id, person.data(), profile.data() ?? null) : null;
      })),
      Promise.all(relIds.map(async (id) => {
        const rel = await getDoc(doc(db, 'trees', treeId, 'relationships', id));
        return rel.exists() ? ({ ...rel.data(), id } as Relationship) : null;
      })),
    ]);
    const now = tree.get();
    const changed = new Map(people.filter((p): p is Person => p !== null).map((p) => [p.id, p]));
    const have = new Set(now.persons.map((p) => p.id));
    const haveRels = new Set(now.relationships.map((r) => r.id));
    tree.set({
      persons: [...now.persons.map((p) => changed.get(p.id) ?? p), ...[...changed.values()].filter((p) => !have.has(p.id))],
      relationships: [...now.relationships, ...rels.filter((r): r is Relationship => r !== null && !haveRels.has(r.id))],
    });
  } catch {
    relIds.forEach((id) => loaded.delete(id));
  }
}

async function act(treeId: string, busy: ResearcherView['busy'], work: (session: Session) => Promise<void>): Promise<void> {
  const session = sessions.get(treeId);
  if (!session) return;
  update(treeId, { busy, error: null, undone: null });
  try {
    await work(session);
  } catch (error) {
    update(treeId, { error: messageOf(error) });
  } finally {
    update(treeId, { busy: null, undo: null });
  }
}

export interface StartOptions { personId: string; depth: ResearchDepth['id']; question?: string; continueFrom?: string }

export const startResearcher = (treeId: string, options: StartOptions) => act(treeId, 'starting', async () => {
  try { await request({ action: 'start', treeId, ...options }); } finally { void refreshCredits(); }
});

/** Let the people being looked into be finished, then rest until someone goes on with it. */
export const pauseResearcher = (treeId: string) => act(treeId, 'pausing', () => request({ action: 'pause', treeId }));

export const resumeResearcher = (treeId: string) => act(treeId, 'resuming', async () => {
  try { await request({ action: 'resume', treeId }); } finally { void refreshCredits(); }
});

export const stopResearcher = (treeId: string) => act(treeId, 'stopping', () => request({ action: 'stop', treeId }));

/** The family's decision on a lead: put it in the tree, or never offer it again. */
export const resolveLead = (treeId: string, lead: Lead, accepted: boolean) => act(treeId, null, async ({ ctx, tree }) => {
  const { finding, placement, runId } = lead;
  const base = { runId, seq: Date.now(), userId: ctx.userId };
  const resolved = [{ id: finding.id, accepted }];
  if (!accepted) {
    await setDoc(doc(db, 'trees', treeId, 'activity', journalDocId('ai-research', runId, base.seq)), journalData({ ...base, k: 'step', resolved }, ctx.userId, serverTimestamp(), 'ai-research'));
    return;
  }
  const { step, sources } = findingStep(finding, placement, base, true);
  await Promise.all(sources.map(async (s) => {
    const ref = doc(db, 'trees', treeId, 'sources', s.id);
    if (!(await getDoc(ref)).exists()) await setDoc(ref, { title: s.title.slice(0, 300) || s.site, publication: s.url.slice(0, 900), repository: s.site, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }));
  const entry: AiEntry = { ...step.entry, resolved, finding, placement };
  if (!(await createFirestoreIO(ctx, tree, 'ai-research').commit({ ...step, entry }))) throw new Error('Someone in this lead is no longer in the tree, so it could not be added.');
});

export const undoResearcher = (treeId: string) => act(treeId, 'undoing', async ({ ctx, tree }) => {
  const { run, view } = useResearcherStore.getState().views[treeId]?.data ?? {};
  if (!run) return;
  // A paused run could be gone on with later, adding to what was just taken out.
  if (view?.status === 'paused') await request({ action: 'stop', treeId });
  const undone = await undoRun(ctx, run, tree, (done, total) => update(treeId, { undo: { done, total } }), 'ai-research');
  update(treeId, { undone });
});

export const clearUndone = (treeId: string) => update(treeId, { undone: null });

export function closeResearcher(): void {
  for (const { stop, timer } of sessions.values()) {
    stop();
    clearInterval(timer);
  }
  sessions.clear();
  useResearcherStore.setState({ views: {}, settings: null });
}
