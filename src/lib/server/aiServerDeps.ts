import { FieldPath, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import type { Relationship } from '@/lib/types';
import type { PersonGenealogy, TreeSource } from '@/lib/types/genealogy';
import { EMPTY_GENEALOGY } from '@/lib/types/genealogy';
import { toPerson } from '@/lib/firebase/personRecords';
import { CONTEXT_LIMITS, type AiContextInput } from '@/lib/ai/context';
import { EMPTY_MONTH, EMPTY_USER, committedUsd, monthKey, reserve, settle, type MonthUsage, type UserUsage } from '@/lib/ai/budget';
import type { AssistantDeps, UsageStore } from '@/lib/ai/assistant';
import { adminDb, firebaseProjectId } from './firebaseAdmin';
import { verifyFirebaseIdToken } from './verifyIdToken';
import { firestoreCreditStore } from './creditStore';
import { getCreditSettings } from '@/lib/credits/config';

/**
 * Usage lives in `aiUsage/{YYYY-MM}` (site-wide spend and reservations) and
 * `aiUsage/{YYYY-MM}/users/{uid}` (rate limits). Firestore rules deny all
 * client access to these paths (default deny), so only this server can
 * read or change the spend counter.
 */
export function firestoreUsageStore(db: Firestore = adminDb()): UsageStore {
  const refs = (uid: string, now: number) => {
    const month = db.collection('aiUsage').doc(monthKey(new Date(now)));
    return { month, user: month.collection('users').doc(uid) };
  };
  return {
    async reserve({ uid, requestId, maxCostUsd, capUsd, now, background, paid }) {
      const r = refs(uid, now);
      return db.runTransaction(async (tx) => {
        const [m, u] = await Promise.all([tx.get(r.month), tx.get(r.user)]);
        const result = reserve({
          month: { ...EMPTY_MONTH, ...(m.data() as Partial<MonthUsage> | undefined) },
          user: { ...EMPTY_USER, ...(u.data() as Partial<UserUsage> | undefined) },
          requestId,
          maxCostUsd,
          capUsd,
          now,
          background,
          paid,
        });
        if (result.ok) {
          tx.set(r.month, { ...result.month, capUsd, updatedAt: now });
          tx.set(r.user, { ...result.user, updatedAt: now });
        }
        return result;
      });
    },
    async settle({ uid, requestId, costUsd, paidUsd, inputTokens, outputTokens, now }) {
      const r = refs(uid, now);
      return db.runTransaction(async (tx) => {
        const [m, u] = await Promise.all([tx.get(r.month), tx.get(r.user)]);
        const next = settle({
          month: { ...EMPTY_MONTH, ...(m.data() as Partial<MonthUsage> | undefined) },
          user: { ...EMPTY_USER, ...(u.data() as Partial<UserUsage> | undefined) },
          requestId,
          costUsd,
          paidUsd,
          inputTokens,
          outputTokens,
        });
        tx.set(r.month, { ...next.month, updatedAt: now }, { merge: true });
        tx.set(r.user, { ...next.user, updatedAt: now }, { merge: true });
        return { monthSpentUsd: next.month.costUsd };
      });
    },
    async monthSpent(now) {
      const snap = await db.collection('aiUsage').doc(monthKey(new Date(now))).get();
      return committedUsd({ ...EMPTY_MONTH, ...(snap.data() as Partial<MonthUsage> | undefined) }, now);
    },
  };
}

export async function verifyIdToken(token: string): Promise<{ uid: string; emailVerified: boolean }> {
  return verifyFirebaseIdToken(token, { projectId: firebaseProjectId() });
}

export async function treeRole(treeId: string, uid: string, db: Firestore = adminDb()): Promise<'owner' | 'editor' | 'viewer' | null> {
  const tree = await db.collection('trees').doc(treeId).get();
  if (!tree.exists) return null;
  if (tree.get('userId') === uid) return 'owner';
  const member = await tree.ref.collection('members').doc(uid).get();
  const level = member.exists ? member.get('accessLevel') : null;
  return level === 'editor' || level === 'viewer' ? level : null;
}

const chunk = <T,>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, i * size + size));

/**
 * Load the focus person's family neighbourhood: relationships found level by
 * level (up to three links away, at most ~80 people), then each person's
 * public, profile, and genealogy documents, and the sources they cite.
 * Reads scale with the neighbourhood, not the tree (a 3,000-person tree
 * costs the same as a 100-person one).
 */
export async function loadContextData(treeId: string, focusId: string, db: Firestore = adminDb()): Promise<AiContextInput | null> {
  const tree = db.collection('trees').doc(treeId);
  const focus = await tree.collection('persons').doc(focusId).get();
  if (!focus.exists) return null;

  const ids = new Set([focusId]);
  const rels = new Map<string, Relationship>();
  let frontier = [focusId];
  const maxIds = CONTEXT_LIMITS.maxPeople * 2;
  for (let depth = 0; depth < 3 && frontier.length && ids.size < maxIds; depth++) {
    const next: string[] = [];
    for (const part of chunk(frontier, 30)) {
      const [a, b] = await Promise.all([
        tree.collection('relationships').where('person1Id', 'in', part).get(),
        tree.collection('relationships').where('person2Id', 'in', part).get(),
      ]);
      for (const d of [...a.docs, ...b.docs]) {
        const rel = { ...(d.data() as Omit<Relationship, 'id'>), id: d.id } as Relationship;
        rels.set(d.id, rel);
        for (const pid of [rel.person1Id, rel.person2Id]) {
          if (!ids.has(pid) && ids.size < maxIds) {
            ids.add(pid);
            next.push(pid);
          }
        }
      }
    }
    frontier = next;
  }

  const idList = [...ids];
  const refs: DocumentReference[] = idList.flatMap((id) => {
    const p = tree.collection('persons').doc(id);
    return [p, p.collection('restricted').doc('profile'), p.collection('restricted').doc('genealogy')];
  });
  const snaps = (await Promise.all(chunk(refs, 300).map((part) => db.getAll(...part)))).flat();
  const persons = [];
  const genealogy = new Map<string, PersonGenealogy>();
  for (let i = 0; i < idList.length; i++) {
    const [pub, profile, gen] = snaps.slice(i * 3, i * 3 + 3);
    if (!pub.exists) continue;
    persons.push(toPerson(idList[i], pub.data() as Record<string, unknown>, profile.exists ? (profile.data() as Record<string, unknown>) : null));
    if (gen.exists) genealogy.set(idList[i], { ...EMPTY_GENEALOGY, ...(gen.data() as Partial<PersonGenealogy>) });
  }
  const present = new Set(persons.map((p) => p.id));
  const relationships = [...rels.values()].filter((r) => present.has(r.person1Id) && present.has(r.person2Id));

  const sourceIds = new Set<string>();
  const json = JSON.stringify([...genealogy.values(), ...relationships.map((r) => r.citations ?? []), ...relationships.map((r) => r.facts ?? [])]);
  for (const m of json.matchAll(/"sourceId":"([^"]+)"/g)) sourceIds.add(m[1]);
  const sources: TreeSource[] = [];
  for (const part of chunk([...sourceIds], 30)) {
    const snap = await tree.collection('sources').where(FieldPath.documentId(), 'in', part).get();
    for (const d of snap.docs) sources.push({ ...(d.data() as Omit<TreeSource, 'id'>), id: d.id });
  }

  return { focusId, persons, genealogy, relationships, sources };
}

/** Firestore is initialized on first use, so a bad token is rejected before admin credentials are touched. */
export function serverAssistantDeps(config: AssistantDeps['config']): AssistantDeps {
  let db: Firestore | null = null;
  let store: UsageStore | null = null;
  const getDb = () => (db ??= adminDb());
  const usage = () => (store ??= firestoreUsageStore(getDb()));
  const credits = getCreditSettings();
  return {
    config,
    verifyToken: verifyIdToken,
    credits: { store: firestoreCreditStore(), costs: credits.costs },
    getRole: (treeId, uid) => treeRole(treeId, uid, getDb()),
    loadData: (treeId, personId) => loadContextData(treeId, personId, getDb()),
    usage: {
      reserve: (input) => usage().reserve(input),
      settle: (input) => usage().settle(input),
      monthSpent: (now) => usage().monthSpent(now),
    },
  };
}
