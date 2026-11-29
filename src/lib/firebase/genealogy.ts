import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db } from './config';
import { batchDeleteDocs } from './firestore';
import {
  EMPTY_GENEALOGY,
  type PersonGenealogy,
  type TreeSource,
} from '@/lib/types/genealogy';

export const GENEALOGY_DOC_ID = 'genealogy';

export function genealogyRef(treeId: string, personId: string) {
  return doc(db, 'trees', treeId, 'persons', personId, 'restricted', GENEALOGY_DOC_ID);
}

function isPermissionDenied(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === 'permission-denied'
  );
}

function toGenealogy(data: Record<string, unknown>): PersonGenealogy {
  return {
    ...EMPTY_GENEALOGY,
    ...(data as Partial<PersonGenealogy>),
  };
}

/** Full genealogy detail for one person, or null if absent or not visible to this viewer. */
export async function getPersonGenealogy(
  treeId: string,
  personId: string
): Promise<PersonGenealogy | null> {
  try {
    const snap = await getDoc(genealogyRef(treeId, personId));
    return snap.exists() ? toGenealogy(snap.data() as Record<string, unknown>) : null;
  } catch (err) {
    if (isPermissionDenied(err)) return null;
    throw err;
  }
}

/** Genealogy for many persons, fetched with bounded concurrency (used by export). */
export async function getGenealogyForPersons(
  treeId: string,
  personIds: string[],
  concurrency = 50
): Promise<Map<string, PersonGenealogy>> {
  const result = new Map<string, PersonGenealogy>();
  let next = 0;
  const worker = async () => {
    while (next < personIds.length) {
      const id = personIds[next++];
      const g = await getPersonGenealogy(treeId, id);
      if (g) result.set(id, g);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, personIds.length) }, worker));
  return result;
}

export async function savePersonGenealogy(
  treeId: string,
  personId: string,
  genealogy: PersonGenealogy
): Promise<void> {
  await setDoc(genealogyRef(treeId, personId), {
    ...stripUndefined(genealogy),
    updatedAt: serverTimestamp(),
  });
}

export async function getTreeSources(treeId: string): Promise<TreeSource[]> {
  const snapshot = await getDocs(collection(db, 'trees', treeId, 'sources'));
  return snapshot.docs.map((d) => {
    const data = d.data() as Omit<TreeSource, 'id'>;
    return { ...data, id: d.id };
  });
}

export async function deleteAllTreeSources(treeId: string): Promise<void> {
  const snapshot = await getDocs(collection(db, 'trees', treeId, 'sources'));
  if (snapshot.empty) return;
  await batchDeleteDocs(snapshot.docs.map((d) => d.ref));
}

/** Firestore rejects `undefined`; drop such keys recursively. */
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((v) => stripUndefined(v)) as unknown as T;
  }
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out as T;
  }
  return value;
}
