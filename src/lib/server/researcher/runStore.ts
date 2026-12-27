import { FieldValue, Timestamp, type DocumentReference, type DocumentSnapshot, type Firestore } from 'firebase-admin/firestore';
import type { CreditStore } from '@/lib/credits/payments';
import { stripUndefined } from '@/lib/firebase/stripUndefined';
import { toPerson } from '@/lib/firebase/personRecords';
import { planFill } from '@/lib/research/fill';
import { foldJournal, type FilledPerson, type JournalEntry } from '@/lib/research/journal';
import { createRecords, genealogyValues, journalDocId, profileValues, publicData } from '@/lib/research/treeRecords';
import type { RunStore, TreeData } from '@/lib/researcher/run';
import type { AiEntry, RunRecord, RunView } from '@/lib/researcher/types';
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

/** The run already going on this tree, if there is one. */
export async function activeRun(db: Firestore, treeId: string): Promise<RunRecord | null> {
  const found = await db.collection(RUNS).where('treeId', '==', treeId).where('status', 'in', ['running', 'stopping']).limit(1).get();
  return found.empty ? null : (found.docs[0].data() as RunRecord);
}

/** Record a new run, unless one is already going. */
export async function createRun(db: Firestore, run: RunRecord): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const found = await tx.get(db.collection(RUNS).where('treeId', '==', run.treeId).where('status', 'in', ['running', 'stopping']).limit(1));
    if (!found.empty) return false;
    const start: JournalEntry = { k: 'start', runId: run.runId, seq: run.startedAt, startPersonId: run.startPersonId, state: 'running' };
    tx.set(runRef(db, run.runId), stripUndefined(run));
    tx.set(viewRef(db, run), viewDoc(run, []));
    tx.set(db.collection('trees').doc(run.treeId).collection('activity').doc(journalDocId('ai-research', run.runId, run.startedAt)), journalData(start, run.userId, FieldValue.serverTimestamp(), 'ai-research'));
    return true;
  });
}

/** Ask a run to stop. The worker notices within seconds. */
export async function requestStop(db: Firestore, runId: string): Promise<void> {
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(runRef(db, runId));
    if (snap.get('status') !== 'running') return;
    tx.update(snap.ref, { status: 'stopping' });
    tx.update(viewRef(db, snap.data() as RunRecord), { status: 'stopping' });
  });
}

/** When a tree is deleted: end its runs, give back what was not used, and forget them. */
export async function forgetRuns(db: Firestore, credits: CreditStore, treeId: string): Promise<void> {
  const runs = await db.collection(RUNS).where('treeId', '==', treeId).get();
  for (const doc of runs.docs) {
    const run = doc.data() as RunRecord;
    if (run.status !== 'finished') await credits.settleDebit(run.userId, `research-${run.runId}`, run.creditsUsed);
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
    claim: (leaseId, leaseMs) => db.runTransaction(async (tx) => {
      const snap = await tx.get(runRef(db, runId));
      const run = snap.data() as RunRecord | undefined;
      if (!run || run.status === 'finished') return null;
      if (run.leaseId && run.leaseId !== leaseId && run.leaseUntil > Date.now()) return 'busy' as const;
      lease = leaseId;
      current = { ...run, leaseId, leaseUntil: Date.now() + leaseMs };
      tx.update(snap.ref, { leaseId, leaseUntil: current.leaseUntil });
      return current;
    }),

    save: (run, lanes) => db.runTransaction(async (tx) => {
      const snap = await tx.get(runRef(db, runId));
      if (!snap.exists || snap.get('leaseId') !== lease) return { held: false, stop: false };
      const stop = snap.get('status') === 'stopping';
      const next = { ...run, status: stop ? 'stopping' as const : run.status };
      tx.set(snap.ref, stripUndefined(next));
      tx.set(viewRef(db, run), viewDoc(next, lanes));
      return { held: true, stop };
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
      const done = { ...run, leaseId: null, leaseUntil: 0 };
      const treeExists = (await tree().get()).exists;
      await runRef(db, runId).set(stripUndefined(done));
      if (treeExists) {
        await viewRef(db, run).set(viewDoc(done, []));
        if (run.peopleAdded > 0) {
          await tree().collection('activity').add({
            type: 'research_finished', description: `The AI researcher added ${run.peopleAdded} ${run.peopleAdded === 1 ? 'person' : 'people'} to the tree`,
            userId: run.userId, userDisplayName: null, personId: null, timestamp: Timestamp.now(),
          });
        }
      }
      await credits.settleDebit(run.userId, `research-${runId}`, run.creditsUsed);
    },
  };
}
