'use client';

import { create } from 'zustand';
import { authFetch, readApi } from '@/lib/api/authFetch';
import { logTreeActivity } from '@/lib/firebase/activity';
import { getTreePersons } from '@/lib/firebase/firestore';
import { getTreeRelationships } from '@/lib/firebase/relationships';
import { useTreeStore } from '@/lib/stores/treeStore';
import { createEngine, type Engine } from './engine';
import { createFirestoreIO, createTreeCopy, ensureSources, loadResearch, undoRun, type ResearchContext, type TreeCopyHandle, type UndoResult } from './firestoreIO';
import { DEFAULT_OPTIONS, type ResearchState, type RunOptions } from './journal';
import type { SourceStatus } from './types';

/**
 * Research keeps running while the user moves around the app, so the engine
 * lives here rather than in a component. One browser tab at a time may work on
 * a tree (Web Locks); after a reload the journal says where to pick up.
 */

export type ResearchPhase = 'loading' | 'idle' | 'starting' | 'running' | 'paused' | 'finished' | 'undoing' | 'other-tab';

export interface ResearchView {
  phase: ResearchPhase;
  state: ResearchState | null;
  activity: string[];
  failures: number;
  error: string | null;
  undo: { done: number; total: number } | null;
  undone: UndoResult | null;
  /** Changes on every update; the journal state itself is updated in place. */
  version: number;
}

interface ResearchStore {
  views: Record<string, ResearchView>;
  sources: SourceStatus[] | null;
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
}

export const useResearchStore = create<ResearchStore>((set) => ({
  views: {},
  sources: null,
  panelOpen: false,
  setPanelOpen: (panelOpen) => set({ panelOpen }),
}));

interface Session {
  ctx: ResearchContext & { displayName: string | null };
  state: ResearchState;
  tree: TreeCopyHandle;
  engine: Engine | null;
  release: (() => void) | null;
}

const sessions = new Map<string, Session>();
const opening = new Map<string, Promise<Session>>();
const EMPTY_VIEW: ResearchView = { phase: 'loading', state: null, activity: [], failures: 0, error: null, undo: null, undone: null, version: 0 };

function update(treeId: string, change: Partial<ResearchView>) {
  useResearchStore.setState((s) => {
    const view = s.views[treeId] ?? EMPTY_VIEW;
    return { views: { ...s.views, [treeId]: { ...view, ...change, version: view.version + 1 } } };
  });
}

const scheduled = new Set<string>();
/** Many small steps finish per second; redraw at most ten times. */
function refresh(session: Session) {
  const { treeId } = session.ctx;
  if (scheduled.has(treeId)) return;
  scheduled.add(treeId);
  setTimeout(() => {
    scheduled.delete(treeId);
    if (sessions.get(treeId) !== session || !session.engine) return;
    update(treeId, { activity: session.engine.activity(), failures: session.engine.failures(), state: session.state });
  }, 100);
}

const MARKER = 'opentree-research';
const setMarker = (session: Session | null) => {
  try {
    if (session) localStorage.setItem(MARKER, JSON.stringify(session.ctx));
    else localStorage.removeItem(MARKER);
  } catch {
    // Private windows may refuse storage; opening the tree still resumes the run.
  }
};

/** Hold the tree's research lock until released; null when another tab has it. */
async function takeLock(treeId: string): Promise<(() => void) | null> {
  if (!('locks' in navigator)) return () => undefined;
  return new Promise((resolve) => {
    void navigator.locks.request(`opentree-research-${treeId}`, { ifAvailable: true }, (lock) => {
      if (!lock) {
        resolve(null);
        return;
      }
      return new Promise<void>((release) => resolve(release));
    });
  });
}

function phaseOf(state: ResearchState): ResearchPhase {
  const run = state.latest;
  return !run || run.undone ? 'idle' : run.state === 'running' ? 'paused' : run.state;
}

async function openSession(ctx: Session['ctx']): Promise<Session> {
  const existing = sessions.get(ctx.treeId);
  if (existing) return existing;
  const pending = opening.get(ctx.treeId);
  if (pending) return pending;
  const task = (async () => {
    update(ctx.treeId, { phase: 'loading', error: null });
    const key = `${ctx.userId}:${ctx.treeId}`;
    const store = useTreeStore.getState();
    const loaded = store.personsKey === key && store.relationshipsKey === key;
    const [state, persons, relationships] = await Promise.all([
      loadResearch(ctx.treeId),
      loaded ? store.persons : getTreePersons(ctx.treeId),
      loaded ? store.relationships : getTreeRelationships(ctx.treeId),
    ]);
    const session: Session = { ctx, state, tree: createTreeCopy(ctx, { persons, relationships }), engine: null, release: null };
    sessions.set(ctx.treeId, session);
    update(ctx.treeId, { phase: phaseOf(state), state });
    return session;
  })();
  opening.set(ctx.treeId, task);
  try {
    return await task;
  } catch (error) {
    update(ctx.treeId, { phase: 'idle', error: messageOf(error) });
    throw error;
  } finally {
    opening.delete(ctx.treeId);
  }
}

const messageOf = (error: unknown) => {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : '';
  if (code === 'permission-denied') return 'Your account can no longer edit this tree, so research stopped. Everything found so far is saved.';
  return error instanceof Error ? error.message : 'Something went wrong. Everything found so far is saved.';
};

export async function loadSources(): Promise<SourceStatus[]> {
  const result = await readApi<{ sources: SourceStatus[] }>(await authFetch('/api/research/sources'));
  const sources = result.ok ? result.data.sources : [];
  useResearchStore.setState({ sources });
  return sources;
}

/** Drive the engine until it pauses, finishes, or fails. */
async function drive(session: Session, action: (engine: Engine) => Promise<void>) {
  const { treeId, userId, displayName } = session.ctx;
  if (session.engine?.isRunning()) return;
  update(treeId, { phase: 'starting', error: null, undone: null });
  const release = await takeLock(treeId);
  if (!release) {
    update(treeId, { phase: 'other-tab' });
    return;
  }
  session.release = release;
  const before = session.state.latest?.adds.length ?? 0;
  const beforeRun = session.state.latest?.runId;
  try {
    const sources = useResearchStore.getState().sources ?? (await loadSources().catch(() => []));
    await ensureSources(treeId);
    const familySearch = sources.some((s) => s.id === 'familysearch' && s.state === 'ready');
    session.engine = createEngine({
      io: createFirestoreIO(session.ctx, session.tree), state: session.state, userId, familySearch,
      onChange: () => refresh(session),
    });
    setMarker(session);
    update(treeId, { phase: 'running' });
    await action(session.engine);
    const run = session.state.latest;
    const found = (run?.adds.length ?? 0) - (run?.runId === beforeRun ? before : 0);
    if (run?.state === 'finished' && found > 0) {
      await logTreeActivity(treeId, { userId, userDisplayName: displayName }, 'research_finished', `Research added ${found} ${found === 1 ? 'person' : 'people'} to the tree`);
    }
    update(treeId, { phase: phaseOf(session.state), state: session.state, activity: [], failures: session.engine.failures() });
  } catch (error) {
    if (sessions.get(treeId) === session) update(treeId, { phase: phaseOf(session.state), state: session.state, activity: [], error: messageOf(error) });
  } finally {
    if (sessions.get(treeId) === session) setMarker(null);
    session.release?.();
    session.release = null;
  }
}

type Who = { treeId: string; ownerId: string; userId: string; displayName: string | null };

/** Load a tree's research and continue it if this user left it running. */
export async function openResearch(who: Who, canEdit = true): Promise<void> {
  const session = await openSession(who);
  const run = session.state.latest;
  if (canEdit && run && !run.undone && run.state === 'running' && run.startedBy === who.userId && !session.engine?.isRunning()) {
    void drive(session, (engine) => engine.resume());
  }
}

/** After a reload anywhere in the app, continue the run that was in progress. */
export async function resumeMarked(userId: string): Promise<void> {
  try {
    const who = JSON.parse(localStorage.getItem(MARKER) ?? 'null') as Who | null;
    if (who?.treeId && who.userId === userId) await openResearch(who);
  } catch {
    // Opening the tree itself offers to resume.
  }
}

export async function startResearch(who: Who, startPersonId: string, options: Partial<RunOptions> = {}): Promise<void> {
  const session = await openSession(who);
  await drive(session, (engine) => engine.start(startPersonId, { ...DEFAULT_OPTIONS, ...options }));
}

export async function continueResearch(treeId: string, more?: Partial<RunOptions>): Promise<void> {
  const session = sessions.get(treeId);
  if (session) await drive(session, (engine) => engine.resume(more));
}

export async function pauseResearch(treeId: string): Promise<void> {
  const session = sessions.get(treeId);
  await session?.engine?.pause();
}

export async function resolveReview(treeId: string, reviewId: string, accepted: boolean): Promise<void> {
  const session = sessions.get(treeId);
  if (!session) return;
  const { treeId: id, userId } = session.ctx;
  try {
    session.engine ??= createEngine({ io: createFirestoreIO(session.ctx, session.tree), state: session.state, userId, familySearch: false, onChange: () => refresh(session) });
    await session.engine.resolve(reviewId, accepted);
    update(id, { state: session.state, error: null });
    // A confirmed link opens a new branch to follow.
    if (accepted && !session.engine.isRunning() && session.state.latest?.state !== 'paused') await drive(session, (engine) => engine.resume());
  } catch (error) {
    update(id, { error: messageOf(error) });
  }
}

export async function undoResearch(treeId: string): Promise<void> {
  const session = sessions.get(treeId);
  const run = session?.state.latest;
  if (!session || !run || run.undone) return;
  await session.engine?.pause();
  update(treeId, { phase: 'undoing', error: null, undo: { done: 0, total: 1 } });
  try {
    const undone = await undoRun(session.ctx, run, session.tree, (done, total) => update(treeId, { undo: { done, total } }));
    session.state = await loadResearch(treeId);
    session.engine = null;
    update(treeId, { phase: phaseOf(session.state), state: session.state, undo: null, undone, activity: [] });
  } catch (error) {
    update(treeId, { phase: phaseOf(session.state), undo: null, error: `${messageOf(error)} Undo again to finish it.` });
  }
}

/** On sign-out: stop everything and forget it. The journal keeps the run. */
export function closeResearch(): void {
  for (const session of sessions.values()) {
    session.engine?.dispose();
    session.release?.();
  }
  sessions.clear();
  useResearchStore.setState({ views: {}, sources: null, panelOpen: false });
}

export async function connectFamilySearch(treeId: string): Promise<string | null> {
  const result = await readApi<{ url: string }>(await authFetch('/api/research/familysearch/connect', { method: 'POST', body: JSON.stringify({ returnTo: `/tree/${treeId}` }) }));
  if (!result.ok) return result.message;
  window.location.assign(result.data.url);
  return null;
}
