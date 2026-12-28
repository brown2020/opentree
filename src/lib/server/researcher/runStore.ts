import { FieldValue, Timestamp, type DocumentReference, type DocumentSnapshot, type Firestore } from 'firebase-admin/firestore';
import type { CreditStore } from '@/lib/credits/payments';
import { stripUndefined } from '@/lib/firebase/stripUndefined';
import { toPerson } from '@/lib/firebase/personRecords';
import { planFill } from '@/lib/research/fill';
import { foldJournal, type FilledPerson, type JournalEntry } from '@/lib/research/journal';
import { createRecords, genealogyValues, journalDocId, profileValues, publicData } from '@/lib/research/treeRecords';
import { usedCredits, type RunStore, type TreeData } from '@/lib/researcher/run';
import type { AiEntry, RunRecord, RunStatus, RunView } from '@/lib/researcher/types';
import type { Person, Relationship } from '@/lib/types';
import { EMPTY_GENEALOGY, type PersonGenealogy } from '@/lib/types/genealogy';
import { treeRole } from '@/lib/server/aiServerDeps';

/**
 * Where AI research runs live. The working record is `aiResearch/{runId}`,
 * which the security rules leave closed to every browser. What the family
 * sees is a small live view and the journal, both in the tree's activity
 * collection, so the existing rules for members apply.
 */

const { profileData, relData, toProfileWrite, journalData } = createRecords(Timestamp);
const RUNS = 'aiResearch';

export const runRef = (db: Firestore, runId: string) => db.collection(RUNS).doc(runId);
const viewRef = (db: Firestore, run: Pick<RunRecord, 'treeId' | 'runId'>) => db.collection('trees').doc(run.treeId).collection('activity').doc(`ai-run-${run.runId}`);

export function runView(run: RunRecord, lanes: RunView['lanes']): RunView {
  return stripUndefined({
    type: 'ai-research-run', runId: run.runId, startPersonId: run.startPersonId, question: run.question, status: run.status, reason: run.reason, message: run.message,
    startedAt: run.startedAt, beatAt: run.beatAt, creditsLimit: run.creditsLimit, creditsUsed: run.creditsUsed, lanes, userId: run.userId,
    counts: { ...run.counts, tasksDone: run.tasks.filter((t) => t.state === 'done' || t.state === 'stalled').length, tasksLeft: run.tasks.filter((t) => t.state === 'todo' || t.state === 'doing').length },
  } satisfies RunView);
}
const viewDoc = (run: RunRecord, lanes: RunView['lanes']) => ({ ...runView(run, lanes), description: 'AI research', userDisplayName: null, personId: null, timestamp: Timestamp.fromMillis(0) });

const OPEN: RunStatus[] = ['running', 'pausing', 'paused', 'stopping'];

/** The run already going or paused on this tree, if there is one. */
export async function activeRun(db: Firestore, treeId: string): Promise<RunRecord | null> {
  const found = await db.collection(RUNS).where('treeId', '==', treeId).where('status', 'in', OPEN).limit(1).get();
  return found.empty ? null : (found.docs[0].data() as RunRecord);
}

/** Record a new run, unless one is already going. */
export async function createRun(db: Firestore, run: RunRecord): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const found = await tx.get(db.collection(RUNS).where('treeId', '==', run.treeId).where('status', 'in', OPEN).limit(1));
    if (!found.empty) return false;
    const start: JournalEntry = { k: 'start', runId: run.runId, seq: run.startedAt, startPersonId: run.startPersonId, state: 'running' };
    tx.set(runRef(db, run.runId), stripUndefined(run));
    tx.set(viewRef(db, run), viewDoc(run, []));
    tx.set(db.collection('trees').doc(run.treeId).collection('activity').doc(journalDocId('ai-research', run.runId, run.startedAt)), journalData(start, run.userId, FieldValue.serverTimestamp(), 'ai-research'));
    return true;
  });
}

/**
 * Ask a run to stop, or to pause. The worker notices within seconds. A paused
 * run has no worker and no credits held, so stopping it just closes it.
 */
export async function requestStop(db: Firestore, runId: string, how: 'stop' | 'pause' = 'stop'): Promise<void> {
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(runRef(db, runId));
    const run = snap.data() as RunRecord | undefined;
    let change: Partial<RunRecord> | null = null;
    if (how === 'pause') change = run?.status === 'running' ? { status: 'pausing' } : null;
    else if (run?.status === 'running' || run?.status === 'pausing') change = { status: 'stopping' };
    else if (run?.status === 'paused') change = STOPPED;
    if (!run || !change) return;
    tx.update(snap.ref, change);
    tx.update(viewRef(db, run), change);
  });
}
const STOPPED = { status: 'finished', reason: 'stopped', message: 'Stopped. Everything found so far is saved.' } as const;

/** Stop everything this person is having researched, when the payment for it is taken back. */
export async function stopRunsOf(db: Firestore, uid: string): Promise<void> {
  const runs = await db.collection(RUNS).where('userId', '==', uid).where('status', 'in', ['running', 'pausing']).get();
  await Promise.all(runs.docs.map((d) => requestStop(db, d.id)));
}

/** Go on with a paused run on newly held credits. False when it is no longer paused. */
export async function resumeRun(db: Firestore, runId: string, stretch: Pick<RunRecord, 'budgetUsd' | 'paid' | 'creditsLimit' | 'usedBefore' | 'holdKey' | 'creditsPerUsd'>, now: number): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(runRef(db, runId));
    const run = snap.data() as RunRecord | undefined;
    if (run?.status !== 'paused') return false;
    const next: RunRecord = { ...run, paid: undefined, ...stretch, status: 'running', reason: undefined, message: undefined, spentUsd: 0, beatAt: now, leaseId: null, leaseUntil: 0 };
    tx.set(snap.ref, stripUndefined(next));
    tx.set(viewRef(db, run), viewDoc(next, []));
    return true;
  });
}

/** Give back what the current stretch of a run did not use. Works once, so it is safe to repeat. */
export async function settleRun(credits: CreditStore, run: RunRecord): Promise<void> {
  const { credits: used, paid } = usedCredits(run);
  await credits.settleDebit(run.userId, run.holdKey ?? `research-${run.runId}`, used, { paid });
}

/** When a tree is deleted: end its runs, give back what was not used, and forget them. */
export async function forgetRuns(db: Firestore, credits: CreditStore, treeId: string): Promise<void> {
  const runs = await db.collection(RUNS).where('treeId', '==', treeId).get();
  for (const doc of runs.docs) {
    const run = doc.data() as RunRecord;
    await settleRun(credits, run);
    await doc.ref.delete();
  }
}

const chunk = <T,>(items: T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, i * size + size));

export async function loadTreeData(db: Firestore, treeId: string): Promise<TreeData | null> {
  const tree = db.collection('trees').doc(treeId);
  const [exists, persons, relationships] = await Promise.all([tree.get(), tree.collection('persons').get(), tree.collection('relationships').get()]);
  if (!exists.exists) return null;
  const profiles = (await Promise.all(chunk(persons.docs.map((d) => d.ref.collection('restricted').doc('profile')), 300).map((refs) => (refs.length ? db.getAll(...refs) : [])))).flat();
  return {
    persons: persons.docs.map((d, i) => toPerson(d.id, d.data(), profiles[i]?.data() ?? null)),
    relationships: relationships.docs.map((d) => ({ ...d.data(), id: d.id }) as Relationship),
  };
}

export async function loadGenealogy(db: Firestore, treeId: string, ids: string[]): Promise<Map<string, PersonGenealogy>> {
  const out = new Map<string, PersonGenealogy>();
  for (const part of chunk(ids, 300)) {
    const snaps = await db.getAll(...part.map((id) => db.doc(`trees/${treeId}/persons/${id}/restricted/genealogy`)));
    snaps.forEach((snap, i) => out.set(part[i], genealogyValues(snap.data())));
  }
  return out;
}

export function firestoreRunStore(db: Firestore, credits: CreditStore, runId: string): RunStore {
  let current: RunRecord | null = null;
  let lease = '';
  const tree = () => db.collection('trees').doc(current!.treeId);
  const person = (id: string) => tree().collection('persons').doc(id);
  const profile = (id: string) => person(id).collection('restricted').doc('profile');
  const genealogy = (id: string) => person(id).collection('restricted').doc('genealogy');
  const people = async (ids: string[]): Promise<Person[]> => {
    if (ids.length === 0) return [];
    const snaps = await db.getAll(...ids.flatMap((id) => [person(id), profile(id)]));
    return ids.flatMap((id, i) => (snaps[i * 2].exists ? [toPerson(id, snaps[i * 2].data()!, snaps[i * 2 + 1].data() ?? null)] : []));
  };

  return {
    async claim(leaseId, leaseMs) {
      const claimed = await db.runTransaction(async (tx) => {
        const snap = await tx.get(runRef(db, runId));
        const run = snap.data() as RunRecord | undefined;
        if (!run) return null;
        if (run.status === 'finished' || run.status === 'paused') return { closed: run };
        if (run.leaseId && run.leaseId !== leaseId && run.leaseUntil > Date.now()) return 'busy' as const;
        lease = leaseId;
        current = { ...run, leaseId, leaseUntil: Date.now() + leaseMs };
        tx.update(snap.ref, { leaseId, leaseUntil: current.leaseUntil });
        return current;
      });
      if (claimed === null || claimed === 'busy' || !('closed' in claimed)) return claimed;
      // The worker that closed it may have died before giving back the credits.
      await settleRun(credits, claimed.closed);
      return null;
    },

    save: (run, lanes) => db.runTransaction(async (tx) => {
      const snap = await tx.get(runRef(db, runId));
      if (!snap.exists || snap.get('leaseId') !== lease) return { held: false, stop: false };
      const asked = snap.get('status') as RunStatus;
      const stop = asked === 'stopping';
      const pause = asked === 'pausing';
      const next = { ...run, status: stop || pause ? asked : run.status };
      tx.set(snap.ref, stripUndefined(next));
      tx.set(viewRef(db, run), viewDoc(next, lanes));
      return { held: true, stop, pause };
    }),

    loadTree: () => loadTreeData(db, current!.treeId),

    async loadHistory() {
      const snap = await tree().collection('activity').where('type', 'in', ['research', 'ai-research']).get();
      const entries = snap.docs.map((d) => d.data() as unknown as AiEntry);
      const state = foldJournal(entries);
      const undone = new Set(state.runs.filter((r) => r.undone).map((r) => r.runId));
      return {
        added: new Set(state.added.keys()), dismissed: state.rejected,
        leads: new Set(entries.filter((e) => e.lead && !undone.has(e.runId)).map((e) => e.lead!.id)),
      };
    },

    genealogy: (ids) => loadGenealogy(db, current!.treeId, ids),

    async refresh(personId) {
      const links = tree().collection('relationships');
      const [a, b] = await Promise.all([links.where('person1Id', '==', personId).get(), links.where('person2Id', '==', personId).get()]);
      const relationships = [...a.docs, ...b.docs].map((d) => ({ ...d.data(), id: d.id }) as Relationship);
      return { relationships, persons: await people([...new Set([personId, ...relationships.flatMap((r) => [r.person1Id, r.person2Id])])]) };
    },

    async canEdit() {
      const role = await treeRole(current!.treeId, current!.userId, db);
      return role === 'owner' || role === 'editor';
    },

    async commit(step, sources, entry, added) {
      const runLease = lease;
      const saved = await db.runTransaction(async (tx) => {
        const journal = tree().collection('activity').doc(journalDocId('ai-research', entry.runId, entry.seq));
        const relRef = (id: string) => tree().collection('relationships').doc(id);
        const all = <T extends DocumentReference>(refs: T[]): Promise<DocumentSnapshot[]> => (refs.length ? tx.getAll(...refs) : Promise.resolve([]));
        const [run, required, created, rels, profiles, genealogies, cited] = await Promise.all([
          tx.get(runRef(db, runId)), all(step.requires.map(person)), all(step.create.map((p) => person(p.id))), all(step.relate.map((r) => relRef(r.id))),
          all(step.fill.map((f) => profile(f.personId))), all(step.fill.map((f) => genealogy(f.personId))), all(sources.map((s) => tree().collection('sources').doc(s.id))),
        ]);
        if (run.get('leaseId') !== runLease || required.some((s) => !s.exists)) return null;
        // Added by research before and no longer here: the user took them out.
        if (step.create.some((p, i) => !created[i].exists && added.has(p.id))) return null;

        const stamp = Timestamp.now();
        const create = step.create.filter((_, i) => !created[i].exists);
        const relate = step.relate.filter((_, i) => !rels[i].exists);
        for (const p of create) {
          tx.set(person(p.id), { ...publicData(p), createdAt: stamp, updatedAt: stamp });
          tx.set(profile(p.id), { ...profileData(current!.treeId, p), updatedAt: stamp });
          tx.set(genealogy(p.id), { ...stripUndefined({ ...EMPTY_GENEALOGY, facts: p.facts, citations: p.citations, extra: p.extra }), updatedAt: stamp });
        }
        for (const r of relate) tx.set(relRef(r.id), { ...relData(r), createdAt: stamp });
        const fills: FilledPerson[] = step.fill.map((f, i) => {
          const plan = planFill(f.personId, profileValues(profiles[i].data()), genealogyValues(genealogies[i].data()), f.draft);
          if (Object.keys(plan.profile).length > 0) tx.set(profile(f.personId), { ...toProfileWrite(plan.profile), treeId: current!.treeId, updatedAt: stamp }, { merge: true });
          if (plan.genealogy) tx.set(genealogy(f.personId), { ...stripUndefined(plan.genealogy), updatedAt: stamp });
          return plan.filled;
        });
        sources.forEach((s, i) => {
          if (!cited[i].exists) tx.set(tree().collection('sources').doc(s.id), { title: s.title.slice(0, 300) || s.site, publication: s.url.slice(0, 900), repository: s.site, createdAt: stamp, updatedAt: stamp });
        });
        const createdIds = new Set(create.map((p) => p.id));
        const relIds = new Set(relate.map((r) => r.id));
        const applied: AiEntry = {
          ...entry,
          adds: entry.adds?.filter((a) => createdIds.has(a.id)), rels: entry.rels?.filter((id) => relIds.has(id)),
          fills: fills.filter((f) => Object.keys(f.set).length > 0 || f.facts.length > 0 || f.citations.length > 0),
        };
        tx.set(journal, journalData(applied, entry.userId!, stamp, 'ai-research'));
        return { entry: applied, relationships: relate.map((r) => ({ id: r.id, ...relData(r), createdAt: stamp }) as unknown as Relationship) };
      });
      if (!saved) return null;
      return { ...saved, created: await people([...step.create.map((p) => p.id), ...step.fill.map((f) => f.personId)]) };
    },

    async journal(entry) {
      await tree().collection('activity').doc(journalDocId('ai-research', entry.runId, entry.seq)).set(journalData(entry, entry.userId!, FieldValue.serverTimestamp(), 'ai-research'));
    },

    async finish(run) {
      const treeExists = (await tree().get()).exists;
      const done = await db.runTransaction(async (tx) => {
        const snap = await tx.get(runRef(db, runId));
        // Stop pressed in the moment a pause was being saved.
        const stopped = run.status === 'paused' && snap.get('status') === 'stopping';
        const next: RunRecord = { ...run, ...(stopped ? STOPPED : {}), leaseId: null, leaseUntil: 0 };
        tx.set(snap.ref, stripUndefined(next));
        return next;
      });
      if (treeExists) {
        await viewRef(db, run).set(viewDoc(done, []));
        if (run.peopleAdded > 0 && done.status === 'finished') {
          await tree().collection('activity').add({
            type: 'research_finished', description: `The AI researcher added ${run.peopleAdded} ${run.peopleAdded === 1 ? 'person' : 'people'} to the tree`,
            userId: run.userId, userDisplayName: null, personId: null, timestamp: Timestamp.now(),
          });
        }
      }
      await settleRun(credits, run);
    },
  };
}
