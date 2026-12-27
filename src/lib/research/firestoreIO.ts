import {
  collection, doc, getDoc, getDocs, limit, query, runTransaction, serverTimestamp, setDoc, Timestamp, where, writeBatch,
  type DocumentReference, type DocumentSnapshot,
} from 'firebase/firestore';
import { authFetch, readApi } from '@/lib/api/authFetch';
import { RULES_SAFE_BATCH, packIntoBatches, runWithConcurrency } from '@/lib/firebase/batching';
import { db } from '@/lib/firebase/config';
import { GENEALOGY_DOC_ID, stripUndefined } from '@/lib/firebase/genealogy';
import { RESTRICTED_PROFILE_ID, toPerson } from '@/lib/firebase/personRecords';
import { deleteFile, uploadPhoto } from '@/lib/firebase/storage';
import { gedcomDateToJsDate, parseGedcomDate } from '@/lib/gedcom/date';
import { useTreeStore } from '@/lib/stores/treeStore';
import type { Person, Relationship } from '@/lib/types';
import { EMPTY_GENEALOGY, type PersonGenealogy } from '@/lib/types/genealogy';
import { SOURCES, type PersonDraft } from './drafts';
import { LookupError, type RelationshipDraft, type ResearchIO, type StepWrite } from './engine';
import { planFill, planUnfill, type ProfileValues } from './fill';
import { fingerprint, foldJournal, type FilledPerson, type JournalEntry, type ResearchState, type RunState } from './journal';
import type { LicensedPhoto } from './types';

const treeDoc = (treeId: string, ...path: string[]) => doc(db, 'trees', treeId, ...path);
const personRef = (treeId: string, id: string) => treeDoc(treeId, 'persons', id);
const profileRef = (treeId: string, id: string) => treeDoc(treeId, 'persons', id, 'restricted', RESTRICTED_PROFILE_ID);
const genealogyDoc = (treeId: string, id: string) => treeDoc(treeId, 'persons', id, 'restricted', GENEALOGY_DOC_ID);
const relRef = (treeId: string, id: string) => treeDoc(treeId, 'relationships', id);

/** Journal entries carry this timestamp so they sort below every real activity. */
const JOURNAL_TIME = Timestamp.fromMillis(0);

const RETRYABLE = new Set(['unavailable', 'deadline-exceeded', 'resource-exhausted', 'aborted', 'internal']);
const codeOf = (error: unknown) => (typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : '');
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function withRetry<T>(task: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await task();
    } catch (error) {
      if (attempt >= 5 || !RETRYABLE.has(codeOf(error))) throw error;
      await pause(800 * 2 ** attempt);
    }
  }
}

export async function loadResearch(treeId: string): Promise<ResearchState> {
  const snapshot = await getDocs(query(collection(db, 'trees', treeId, 'activity'), where('type', '==', 'research')));
  return foldJournal(snapshot.docs.map((d) => d.data() as unknown as JournalEntry));
}

const toDate = (value: unknown): Date | null => (value instanceof Timestamp ? value.toDate() : null);
const toText = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

function profileValues(snap: DocumentSnapshot): ProfileValues {
  const data = snap.data() ?? {};
  return {
    birthDate: toDate(data.birthDate), birthDateText: toText(data.birthDateText), birthPlace: toText(data.birthPlace),
    deathDate: toDate(data.deathDate), deathDateText: toText(data.deathDateText), deathPlace: toText(data.deathPlace),
    bio: toText(data.bio), profilePhotoUrl: toText(data.profilePhotoUrl),
    places: Array.isArray(data.places) ? data.places.filter((p): p is string => typeof p === 'string') : [],
  };
}

const genealogyValues = (snap: DocumentSnapshot): PersonGenealogy => ({ ...EMPTY_GENEALOGY, ...(snap.data() as Partial<PersonGenealogy> | undefined) });

function toProfileWrite(values: Partial<ProfileValues>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v instanceof Date ? Timestamp.fromDate(v) : v]));
}

const publicData = (p: PersonDraft) => ({ firstName: p.firstName, lastName: p.lastName, gender: p.gender, isLiving: false });
const dateOf = (text: string | undefined) => {
  const date = gedcomDateToJsDate(parseGedcomDate(text));
  return date ? Timestamp.fromDate(date) : null;
};
const profileData = (treeId: string, p: PersonDraft) => ({
  treeId, middleName: null, maidenName: null,
  birthDate: dateOf(p.birthDateText), birthDateText: p.birthDateText ?? null, birthPlace: p.birthPlace ?? null,
  deathDate: dateOf(p.deathDateText), deathDateText: p.deathDateText ?? null, deathPlace: p.deathPlace ?? null,
  bio: p.bio ?? null, profilePhotoUrl: null, places: p.places, altNames: p.altNames,
});
const relData = (r: RelationshipDraft) => ({
  type: r.type, person1Id: r.person1Id, person2Id: r.person2Id,
  ...(r.pedigree ? { pedigree: r.pedigree } : {}),
  marriageDate: dateOf(r.marriageDateText), divorceDate: null,
  marriageDateText: r.marriageDateText ?? null, marriagePlace: r.marriagePlace ?? null,
  citations: stripUndefined(r.citations), notes: r.notes,
});

function journalData(entry: JournalEntry, userId: string): Record<string, unknown> {
  const { feed, k } = entry;
  const description = (feed?.[0]?.text ?? (k === 'start' ? 'Research started' : 'Research step')).slice(0, 500);
  return { ...stripUndefined(entry), type: 'research', description, userId, userDisplayName: null, personId: null, timestamp: JOURNAL_TIME, at: serverTimestamp() };
}

export interface ResearchContext { treeId: string; ownerId: string; userId: string }

export interface TreeCopy { persons: Person[]; relationships: Relationship[] }

/** The tree in memory: the store's copy while that tree is open, otherwise our own. */
export function createTreeCopy({ treeId, userId }: ResearchContext, initial: TreeCopy) {
  let own = initial;
  const key = `${userId}:${treeId}`;
  const open = () => {
    const s = useTreeStore.getState();
    return s.personsKey === key && s.relationshipsKey === key ? s : null;
  };
  return {
    get(): TreeCopy {
      const store = open();
      if (store) own = { persons: store.persons, relationships: store.relationships };
      return own;
    },
    set(next: TreeCopy) {
      own = next;
      const store = open();
      if (!store) return;
      store.setPersons(next.persons, key);
      store.setRelationships(next.relationships, key);
    },
  };
}
export type TreeCopyHandle = ReturnType<typeof createTreeCopy>;

export function createFirestoreIO(ctx: ResearchContext, tree: TreeCopyHandle): ResearchIO {
  const { treeId, ownerId, userId } = ctx;

  async function commitOnce(step: StepWrite) {
    return runTransaction(db, async (tx) => {
      const journalRef = treeDoc(treeId, 'activity', `research-${step.entry.runId}-${step.entry.seq}`);
      const fillIds = step.fill.map((f) => f.personId);
      const [journal, required, people, rels, profiles, genealogies] = await Promise.all([
        tx.get(journalRef),
        Promise.all(step.requires.map((id) => tx.get(personRef(treeId, id)))),
        Promise.all(step.create.map((p) => tx.get(personRef(treeId, p.id)))),
        Promise.all(step.relate.map((r) => tx.get(relRef(treeId, r.id)))),
        Promise.all(fillIds.map((id) => tx.get(profileRef(treeId, id)))),
        Promise.all(fillIds.map((id) => tx.get(genealogyDoc(treeId, id)))),
      ]);
      const none = { create: [] as PersonDraft[], relate: [] as RelationshipDraft[], profiles: new Map<string, Partial<ProfileValues>>() };
      // A retry after the first attempt was saved but its answer was lost.
      if (journal.exists()) return { entry: journal.data() as unknown as JournalEntry, replayed: true, ...none, create: step.create, relate: step.relate };
      if (required.some((snap) => !snap.exists())) return null;

      const create = step.create.filter((_, i) => !people[i].exists());
      const relate = step.relate.filter((_, i) => !rels[i].exists());
      const fills: FilledPerson[] = [];
      const filledProfiles = new Map<string, Partial<ProfileValues>>();
      const stamp = serverTimestamp();
      for (const p of create) {
        tx.set(personRef(treeId, p.id), { ...publicData(p), createdAt: stamp, updatedAt: stamp });
        tx.set(profileRef(treeId, p.id), { ...profileData(treeId, p), updatedAt: stamp });
        tx.set(genealogyDoc(treeId, p.id), { ...stripUndefined({ ...EMPTY_GENEALOGY, facts: p.facts, citations: p.citations, extra: p.extra }), updatedAt: stamp });
      }
      for (const r of relate) tx.set(relRef(treeId, r.id), { ...relData(r), createdAt: stamp });
      step.fill.forEach((f, i) => {
        const before = profileValues(profiles[i]);
        const result = planFill(f.personId, before, genealogyValues(genealogies[i]), f.draft, f.photo?.url);
        if (Object.keys(result.profile).length > 0) {
          tx.set(profileRef(treeId, f.personId), { ...toProfileWrite(result.profile), treeId, updatedAt: stamp }, { merge: true });
          filledProfiles.set(f.personId, result.profile);
        }
        if (result.genealogy) tx.set(genealogyDoc(treeId, f.personId), { ...stripUndefined(result.genealogy), updatedAt: stamp });
        if (f.photo) {
          tx.set(treeDoc(treeId, 'persons', f.personId, 'photos', f.photo.photoId), {
            url: f.photo.url, thumbnailUrl: f.photo.url, caption: f.photo.caption.slice(0, 500), date: null,
            isProfilePhoto: !before.profilePhotoUrl, storagePath: f.photo.path, createdAt: stamp,
          });
        }
        fills.push(result.filled);
      });
      const createdIds = new Set(create.map((p) => p.id));
      const relIds = new Set(relate.map((r) => r.id));
      const entry: JournalEntry = {
        ...step.entry,
        adds: step.entry.adds?.filter((a) => createdIds.has(a.id)),
        rels: step.entry.rels?.filter((id) => relIds.has(id)),
        fills: fills.filter((f) => Object.keys(f.set).length > 0 || f.facts.length > 0 || f.citations.length > 0),
      };
      tx.set(journalRef, journalData(entry, userId));
      return { entry, replayed: false, create, relate, profiles: filledProfiles };
    });
  }

  return {
    tree: tree.get,
    now: () => Date.now(),
    wait: (ms, signal) => new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, ms);
      signal.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('Stopped', 'AbortError')); }, { once: true });
    }),

    async lookup(request, signal) {
      const response = await authFetch('/api/research/lookup', { method: 'POST', body: JSON.stringify(request), signal });
      if (response.status === 401) throw new Error('Your session has ended. Sign in again to continue the research.');
      const result = await readApi<never>(response);
      if (!result.ok) throw new LookupError(result.message);
      return result.data;
    },

    async commit(step) {
      const result = await withRetry(() => commitOnce(step));
      if (!result) {
        await Promise.all(step.fill.map((f) => (f.photo ? deleteFile(f.photo.path).catch(() => undefined) : undefined)));
        return null;
      }
      const now = Timestamp.now();
      const { persons, relationships } = tree.get();
      const have = new Set(persons.map((p) => p.id));
      const haveRel = new Set(relationships.map((r) => r.id));
      const newPeople = result.create.filter((p) => !have.has(p.id)).map((p) => toPerson(p.id, { ...publicData(p), createdAt: now, updatedAt: now }, profileData(treeId, p)));
      const newRels = result.relate.filter((r) => !haveRel.has(r.id)).map((r) => ({ id: r.id, ...relData(r), createdAt: now }) as Relationship);
      // Someone else (another tab or editor) saved these people first: load what they wrote.
      const skipped = step.create.filter((p) => !have.has(p.id) && !result.create.includes(p));
      const theirs = await Promise.all(skipped.map(async (p) => {
        const [data, profile] = await Promise.all([getDoc(personRef(treeId, p.id)), getDoc(profileRef(treeId, p.id))]);
        return data.exists() ? toPerson(p.id, data.data(), profile.data() ?? null) : null;
      }));
      if (newPeople.length || newRels.length || result.profiles.size || theirs.length) {
        const latest = tree.get();
        tree.set({
          persons: [
            ...latest.persons.map((p) => (result.profiles.has(p.id) ? { ...p, ...toProfileWrite(result.profiles.get(p.id)!) } : p)),
            ...newPeople, ...theirs.filter((p): p is Person => p !== null),
          ],
          relationships: newRels.length > 0 ? [...latest.relationships, ...newRels] : latest.relationships,
        });
      }
      return result.entry;
    },

    async storePhoto(personId: string, ext: string, photo: LicensedPhoto, signal: AbortSignal) {
      const response = await authFetch(`/api/research/photo?file=${encodeURIComponent(photo.file)}`, { signal });
      if (!response.ok) return null;
      const blob = await response.blob();
      const extension = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[blob.type] ?? 'jpg';
      const photoId = `research-${fingerprint(`${ext}|${photo.file}`)}`;
      try {
        const { url, storagePath } = await uploadPhoto(ownerId, treeId, personId, new File([blob], `portrait.${extension}`, { type: blob.type }), photoId);
        return { photoId, path: storagePath, url };
      } catch {
        // A portrait is a bonus: never hold up research because storage refused it.
        return null;
      }
    },
  };
}

/** Tree-level source records the citations point to. */
export async function ensureSources(treeId: string): Promise<void> {
  await Promise.all(Object.values(SOURCES).map(async (s) => {
    const ref = treeDoc(treeId, 'sources', s.sourceId);
    if ((await getDoc(ref)).exists()) return;
    await setDoc(ref, { title: s.title, author: s.author, publication: s.publication, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }));
}

export interface UndoResult { removed: number; kept: string[] }

/**
 * Take back everything a run did. People the user has edited, added to, or
 * linked to someone new since then are kept, along with their links.
 */
export async function undoRun(ctx: ResearchContext, run: RunState, tree: TreeCopyHandle, onProgress: (done: number, total: number) => void): Promise<UndoResult> {
  const { treeId, userId } = ctx;
  const { relationships } = tree.get();
  const ourRels = new Set(run.rels);
  const ourPeople = new Map(run.adds.map((a) => [a.id, a]));
  const photosOf = new Map<string, Set<string>>();
  for (const p of run.photos) photosOf.set(p.personId, (photosOf.get(p.personId) ?? new Set()).add(p.photoId));
  const total = ourPeople.size * 2 + run.fills.length;
  let done = 0;
  const tick = () => onProgress(++done, total);

  const keep = new Set<string>();
  const gone = new Set<string>();
  await runWithConcurrency([...ourPeople.keys()], 8, async (id) => {
    const snap = await withRetry(() => getDoc(personRef(treeId, id)));
    if (!snap.exists()) gone.add(id);
    else {
      const { createdAt, updatedAt } = snap.data() as { createdAt?: Timestamp; updatedAt?: Timestamp };
      const edited = !createdAt || !updatedAt || createdAt.toMillis() !== updatedAt.toMillis();
      const linked = relationships.some((r) => (r.person1Id === id || r.person2Id === id) && !ourRels.has(r.id));
      const extras = edited || linked ? [] : await Promise.all(['photos', 'documents', 'events'].map((name) => getDocs(query(collection(personRef(treeId, id), name), limit(5)))));
      const added = extras.some((list) => list.docs.some((d) => !photosOf.get(id)?.has(d.id)));
      if (edited || linked || added) keep.add(id);
    }
    tick();
  });
  const removing = [...ourPeople.keys()].filter((id) => !keep.has(id) && !gone.has(id));
  const removed = new Set([...removing, ...gone]);

  // Reverse order, so a field filled twice returns to its first state.
  for (const filled of [...run.fills].reverse()) {
    if (!removed.has(filled.id) && !keep.has(filled.id)) {
      await withRetry(() => runTransaction(db, async (tx) => {
        const [profile, genealogy] = await Promise.all([tx.get(profileRef(treeId, filled.id)), tx.get(genealogyDoc(treeId, filled.id))]);
        const plan = planUnfill(profileValues(profile), genealogy.exists() ? genealogyValues(genealogy) : null, filled);
        if (profile.exists() && Object.keys(plan.profile).length > 0) tx.set(profileRef(treeId, filled.id), { ...toProfileWrite(plan.profile), updatedAt: serverTimestamp() }, { merge: true });
        if (plan.genealogy) tx.set(genealogyDoc(treeId, filled.id), { ...stripUndefined(plan.genealogy), updatedAt: serverTimestamp() });
      }));
    }
    tick();
  }

  // A link stays only when it attaches someone we are keeping to someone who remains.
  const dropRels = relationships.filter((r) => ourRels.has(r.id) && (removed.has(r.person1Id) || removed.has(r.person2Id) || !(keep.has(r.person1Id) || keep.has(r.person2Id))));
  const photos = run.photos.filter((p) => !keep.has(p.personId));
  const groups: DocumentReference[][] = [
    ...dropRels.map((r) => [relRef(treeId, r.id)]),
    ...photos.map((p) => [treeDoc(treeId, 'persons', p.personId, 'photos', p.photoId)]),
    ...removing.map((id) => [profileRef(treeId, id), genealogyDoc(treeId, id), personRef(treeId, id)]),
  ];
  await Promise.all(photos.map((p) => deleteFile(p.path).catch(() => undefined)));
  await runWithConcurrency(packIntoBatches(groups, RULES_SAFE_BATCH), 6, async (refs) => {
    await withRetry(async () => {
      const batch = writeBatch(db);
      for (const ref of refs) batch.delete(ref);
      await batch.commit();
    });
    done = Math.min(total, done + refs.length / 3);
    onProgress(Math.round(done), total);
  });

  const entry: JournalEntry = { k: 'undone', runId: run.runId, seq: Math.max(Date.now(), (run.feed.at(-1)?.at ?? 0) + 1), userId };
  await withRetry(() => setDoc(treeDoc(treeId, 'activity', `research-${run.runId}-undone`), journalData(entry, userId)));

  const dropped = new Set(dropRels.map((r) => r.id));
  const touched = run.fills.filter((f) => !removed.has(f.id) && !keep.has(f.id)).map((f) => f.id);
  const fresh = new Map(await Promise.all([...new Set(touched)].map(async (id) => [id, (await getDoc(profileRef(treeId, id))).data() ?? {}] as const)));
  const latest = tree.get();
  tree.set({
    persons: latest.persons.filter((p) => !removed.has(p.id)).map((p) => (fresh.has(p.id) ? toPerson(p.id, publicOf(p), fresh.get(p.id)) : p)),
    relationships: latest.relationships.filter((r) => !dropped.has(r.id)),
  });
  return { removed: removing.length, kept: [...keep].map((id) => ourPeople.get(id)?.name ?? id) };
}

const publicOf = (p: Person) => ({ firstName: p.firstName, lastName: p.lastName, gender: p.gender, isLiving: p.isLiving, createdAt: p.createdAt, updatedAt: p.updatedAt });
