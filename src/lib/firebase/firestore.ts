import {
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  serverTimestamp,
  Timestamp,
  writeBatch,
  deleteField,
  documentId,
  getCountFromServer,
  limit,
  startAfter,
  type DocumentReference,
  type Query,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from './config';
import { BATCH_CONCURRENCY, packIntoBatches, RULES_SAFE_BATCH, runWithConcurrency } from './batching';
import {
  RESTRICTED_PROFILE_ID,
  personDataHasSensitiveFields,
  pickSensitiveFields,
  toPerson,
} from './personRecords';
import { isRenderableImageUrl } from '@/lib/utils/imageUrl';
import { deletePersonFiles } from './storage';
import { removePersonRelationships, deleteAllTreeRelationships } from './relationships';
import { deleteAllTreeMembers, deleteAllTreeInvites } from './members';
import { deleteAllTreeActivity } from './activity';
import { deleteAllTreeSources, GENEALOGY_DOC_ID } from './genealogy';
import { formatGedcomDateValue, gedcomDateToJsDate, parseGedcomDate } from '@/lib/gedcom/date';
import type { Tree, Person } from '@/lib/types';
import type { TreeSchemaFormData, PersonSchemaFormData } from '@/lib/utils/validation';

// Batches stay small: security rules read the tree for each write (see batching.ts).
const BATCH_LIMIT = RULES_SAFE_BATCH;

const READ_PAGE = 500;

/**
 * Read every document matching a query in pages ordered by document id.
 * Large single responses (thousands of documents) can overwhelm the browser
 * transport, notably on the emulator; pages keep each response small.
 */
export async function getAllDocs(base: Query): Promise<QueryDocumentSnapshot[]> {
  const docs: QueryDocumentSnapshot[] = [];
  let cursor: QueryDocumentSnapshot | null = null;
  for (;;) {
    const page: Query = cursor
      ? query(base, orderBy(documentId()), startAfter(cursor), limit(READ_PAGE))
      : query(base, orderBy(documentId()), limit(READ_PAGE));
    const snapshot = await getDocs(page);
    docs.push(...snapshot.docs);
    if (snapshot.docs.length < READ_PAGE) return docs;
    cursor = snapshot.docs[snapshot.docs.length - 1];
  }
}

/**
 * Delete document references in rules-safe batches, several in flight at once.
 */
export async function batchDeleteDocs(
  refs: DocumentReference[]
): Promise<void> {
  const chunks = packIntoBatches(refs.map((ref) => [ref]), BATCH_LIMIT);
  await runWithConcurrency(chunks, BATCH_CONCURRENCY, async (chunk) => {
    const batch = writeBatch(db);
    chunk.forEach((ref) => batch.delete(ref));
    await batch.commit();
  });
}

// Tree operations
export async function createTree(
  userId: string,
  data: TreeSchemaFormData
): Promise<string> {
  const docRef = await addDoc(collection(db, 'trees'), {
    userId,
    name: data.name,
    description: data.description || '',
    rootPersonId: null,
    isPublic: false,
    memberIds: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return docRef.id;
}

export async function getTree(treeId: string): Promise<Tree | null> {
  const docSnap = await getDoc(doc(db, 'trees', treeId));
  if (!docSnap.exists()) return null;
  return { id: docSnap.id, ...docSnap.data() } as Tree;
}

export async function getUserTrees(userId: string): Promise<Tree[]> {
  const q = query(
    collection(db, 'trees'),
    where('userId', '==', userId),
    orderBy('updatedAt', 'desc')
  );
  const snapshot = await getDocs(q);
  return snapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as Tree);
}

export async function getSharedTrees(userId: string): Promise<Tree[]> {
  const q = query(
    collection(db, 'trees'),
    where('memberIds', 'array-contains', userId)
  );
  const snapshot = await getDocs(q);
  return snapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as Tree);
}

export async function updateTree(
  treeId: string,
  data: Partial<TreeSchemaFormData> & { rootPersonId?: string | null; isPublic?: boolean }
): Promise<void> {
  await updateDoc(doc(db, 'trees', treeId), {
    ...data,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteTree(
  treeId: string,
  userId: string
): Promise<void> {
  // Delete all persons and their nested subcollections + storage files
  const personsSnapshot = await getDocs(
    collection(db, 'trees', treeId, 'persons')
  );

  for (const personDoc of personsSnapshot.docs) {
    await deletePersonAndSubcollections(treeId, personDoc.id, userId);
  }

  // Delete tree-level relationships, members, and activity
  await Promise.all([
    deleteAllTreeRelationships(treeId),
    deleteAllTreeMembers(treeId),
    deleteAllTreeInvites(treeId),
    deleteAllTreeActivity(treeId),
    deleteAllTreeSources(treeId),
  ]);

  // Finally, delete the tree document itself
  await deleteDoc(doc(db, 'trees', treeId));
}

async function deleteSubcollectionDocs(
  parentPath: string,
  subcollectionName: string
): Promise<void> {
  const snapshot = await getDocs(
    collection(doc(db, parentPath), subcollectionName)
  );
  if (snapshot.empty) return;
  await batchDeleteDocs(snapshot.docs.map((d) => d.ref));
}

async function deletePersonAndSubcollections(
  treeId: string,
  personId: string,
  userId: string
): Promise<void> {
  const personPath = `trees/${treeId}/persons/${personId}`;

  // Delete nested subcollections. Restricted docs cannot be listed, so delete them by id.
  await Promise.all([
    deleteSubcollectionDocs(personPath, 'photos'),
    deleteSubcollectionDocs(personPath, 'documents'),
    deleteSubcollectionDocs(personPath, 'events'),
    batchDeleteDocs([
      restrictedProfileRef(treeId, personId),
      doc(db, personPath, 'restricted', GENEALOGY_DOC_ID),
    ]),
  ]);

  // Delete storage files for this person
  await deletePersonFiles(userId, treeId, personId);

  // Delete the person document
  await deleteDoc(doc(db, 'trees', treeId, 'persons', personId));
}

function restrictedProfileRef(treeId: string, personId: string) {
  return doc(
    db,
    'trees',
    treeId,
    'persons',
    personId,
    'restricted',
    RESTRICTED_PROFILE_ID
  );
}

function isPermissionDenied(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === 'permission-denied'
  );
}

async function readRestrictedProfile(
  treeId: string,
  personId: string
): Promise<Record<string, unknown> | null> {
  try {
    const snap = await getDoc(restrictedProfileRef(treeId, personId));
    return snap.exists() ? (snap.data() as Record<string, unknown>) : null;
  } catch (err) {
    if (isPermissionDenied(err)) return null;
    throw err;
  }
}

/**
 * Move legacy sensitive fields off the public person document.
 * Fails closed for viewers: a permission error leaves the read path intact.
 */
async function migrateLegacySensitiveFields(
  treeId: string,
  docs: { id: string; data: () => Record<string, unknown> }[]
): Promise<void> {
  const legacy = docs.filter((d) => personDataHasSensitiveFields(d.data()));
  if (legacy.length === 0) return;

  try {
    // Two writes per person.
    const perBatch = Math.floor(BATCH_LIMIT / 2);
    for (let i = 0; i < legacy.length; i += perBatch) {
      const chunk = legacy.slice(i, i + perBatch);
      const existingProfiles = await Promise.all(
        chunk.map((personDoc) => readRestrictedProfile(treeId, personDoc.id))
      );
      const batch = writeBatch(db);
      chunk.forEach((personDoc, index) => {
        const parent = personDoc.data();
        const existing = existingProfiles[index];
        const sensitive = pickSensitiveFields(parent);
        if (
          typeof sensitive.profilePhotoUrl === 'string' &&
          !isRenderableImageUrl(sensitive.profilePhotoUrl)
        ) {
          sensitive.profilePhotoUrl = null;
        }
        const restricted = {
          ...(existing ?? {}),
          ...sensitive,
          updatedAt: serverTimestamp(),
        };
        batch.set(restrictedProfileRef(treeId, personDoc.id), restricted, { merge: true });
        const clear: Record<string, unknown> = { updatedAt: serverTimestamp() };
        for (const key of Object.keys(pickSensitiveFields(parent))) {
          clear[key] = deleteField();
        }
        batch.update(doc(db, 'trees', treeId, 'persons', personDoc.id), clear);
      });
      await batch.commit();
    }
  } catch (err) {
    if (!isPermissionDenied(err)) throw err;
  }
}

// Person operations
/** A date as stored: the point in time for sorting, and the text that keeps "about 1842" honest. */
function dateFields(field: 'birthDate' | 'deathDate', date: Date | null | undefined, text: string | undefined): Record<string, unknown> {
  const parsed = parseGedcomDate(text);
  const value = text === undefined ? date ?? null : gedcomDateToJsDate(parsed);
  return { [field]: value ? Timestamp.fromDate(value) : null, [`${field}Text`]: parsed ? formatGedcomDateValue(parsed) : null };
}

export async function createPerson(
  treeId: string,
  data: PersonSchemaFormData
): Promise<string> {
  const personRef = doc(collection(db, 'trees', treeId, 'persons'));
  const batch = writeBatch(db);
  batch.set(personRef, {
    firstName: data.firstName,
    lastName: data.lastName,
    gender: data.gender,
    isLiving: data.isLiving,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(restrictedProfileRef(treeId, personRef.id), {
    treeId,
    middleName: data.middleName || null,
    maidenName: data.maidenName || null,
    ...dateFields('birthDate', data.birthDate, data.birthDateText),
    birthPlace: data.birthPlace || null,
    ...dateFields('deathDate', data.deathDate, data.deathDateText),
    deathPlace: data.deathPlace || null,
    bio: data.bio || null,
    profilePhotoUrl: null,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
  return personRef.id;
}

export async function getPerson(
  treeId: string,
  personId: string
): Promise<Person | null> {
  const docSnap = await getDoc(doc(db, 'trees', treeId, 'persons', personId));
  if (!docSnap.exists()) return null;
  const data = docSnap.data() as Record<string, unknown>;
  await migrateLegacySensitiveFields(treeId, [{ id: docSnap.id, data: () => data }]);
  const restricted = await readRestrictedProfile(treeId, personId);
  return toPerson(docSnap.id, data, restricted);
}

/**
 * Restricted profiles for a whole tree in one collection-group query (owner
 * and editors only; profiles carry a treeId field for this). Returns null if
 * the viewer may not run the query.
 */
async function readTreeProfiles(
  treeId: string
): Promise<Map<string, Record<string, unknown>> | null> {
  try {
    const docs = await getAllDocs(
      query(collectionGroup(db, 'restricted'), where('treeId', '==', treeId))
    );
    const profiles = new Map<string, Record<string, unknown>>();
    for (const d of docs) {
      const personId = d.ref.parent.parent?.id;
      if (personId && d.id === RESTRICTED_PROFILE_ID) {
        profiles.set(personId, d.data() as Record<string, unknown>);
      }
    }
    return profiles;
  } catch (err) {
    if (isPermissionDenied(err)) return null;
    throw err;
  }
}

/** Read restricted profiles one by one with bounded concurrency. */
async function readProfilesIndividually(
  treeId: string,
  personIds: string[]
): Promise<Map<string, Record<string, unknown>>> {
  const profiles = new Map<string, Record<string, unknown>>();
  let next = 0;
  const worker = async () => {
    while (next < personIds.length) {
      const id = personIds[next++];
      const profile = await readRestrictedProfile(treeId, id);
      if (profile) profiles.set(id, profile);
    }
  };
  await Promise.all(Array.from({ length: Math.min(100, personIds.length) }, worker));
  return profiles;
}

/** Add treeId to older profiles so later loads can use the single query. Best effort. */
async function backfillProfileTreeIds(treeId: string, personIds: string[]): Promise<void> {
  try {
    for (let i = 0; i < personIds.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      for (const id of personIds.slice(i, i + BATCH_LIMIT)) {
        batch.set(restrictedProfileRef(treeId, id), { treeId }, { merge: true });
      }
      await batch.commit();
    }
  } catch {
    // Viewers cannot write; they keep using per-person reads.
  }
}

export async function getTreePersons(treeId: string): Promise<Person[]> {
  const [personDocs, bulkProfiles] = await Promise.all([
    getAllDocs(collection(db, 'trees', treeId, 'persons')),
    readTreeProfiles(treeId),
  ]);
  const docs = personDocs.map((d) => ({
    id: d.id,
    data: () => d.data() as Record<string, unknown>,
  }));
  await migrateLegacySensitiveFields(treeId, docs);

  const profiles = bulkProfiles ?? new Map<string, Record<string, unknown>>();
  const missing = docs.map((d) => d.id).filter((id) => !profiles.has(id));
  if (missing.length > 0) {
    const individual = await readProfilesIndividually(treeId, missing);
    for (const [id, profile] of individual) profiles.set(id, profile);
    if (bulkProfiles && individual.size > 0) {
      void backfillProfileTreeIds(treeId, [...individual.keys()]);
    }
  }

  return docs.map((d) => toPerson(d.id, d.data(), profiles.get(d.id) ?? null));
}

export async function getTreePersonCount(treeId: string): Promise<number> {
  const persons = collection(db, 'trees', treeId, 'persons');
  try {
    return (await getCountFromServer(persons)).data().count;
  } catch (err) {
    // Count queries need list access to every document; viewers fall back to a full read.
    if (!isPermissionDenied(err)) throw err;
    return (await getAllDocs(persons)).length;
  }
}

export async function updatePerson(
  treeId: string,
  personId: string,
  data: Partial<PersonSchemaFormData>
): Promise<void> {
  const publicUpdate: Record<string, unknown> = {};
  const restrictedUpdate: Record<string, unknown> = {};

  if (data.firstName !== undefined) publicUpdate.firstName = data.firstName;
  if (data.lastName !== undefined) publicUpdate.lastName = data.lastName;
  if (data.gender !== undefined) publicUpdate.gender = data.gender;
  if (data.isLiving !== undefined) publicUpdate.isLiving = data.isLiving;

  if (data.middleName !== undefined) restrictedUpdate.middleName = data.middleName || null;
  if (data.maidenName !== undefined) restrictedUpdate.maidenName = data.maidenName || null;
  if (data.birthPlace !== undefined) restrictedUpdate.birthPlace = data.birthPlace || null;
  if (data.deathPlace !== undefined) restrictedUpdate.deathPlace = data.deathPlace || null;
  if (data.bio !== undefined) restrictedUpdate.bio = data.bio || null;
  const existing =
    data.birthDate !== undefined || data.deathDate !== undefined
      ? await readRestrictedProfile(treeId, personId)
      : null;
  // A changed date replaces any imported approximate date text ("ABT 1850").
  if (data.birthDateText !== undefined) {
    Object.assign(restrictedUpdate, dateFields('birthDate', null, data.birthDateText));
  } else if (data.birthDate !== undefined) {
    restrictedUpdate.birthDate = data.birthDate ? Timestamp.fromDate(data.birthDate) : null;
    if (!sameDay(existing?.birthDate, data.birthDate)) restrictedUpdate.birthDateText = null;
  }
  if (data.deathDateText !== undefined) {
    Object.assign(restrictedUpdate, dateFields('deathDate', null, data.deathDateText));
  } else if (data.deathDate !== undefined) {
    restrictedUpdate.deathDate = data.deathDate ? Timestamp.fromDate(data.deathDate) : null;
    if (!sameDay(existing?.deathDate, data.deathDate)) restrictedUpdate.deathDateText = null;
  }

  const batch = writeBatch(db);
  let writes = 0;
  if (Object.keys(publicUpdate).length > 0) {
    publicUpdate.updatedAt = serverTimestamp();
    batch.update(doc(db, 'trees', treeId, 'persons', personId), publicUpdate);
    writes += 1;
  }
  if (Object.keys(restrictedUpdate).length > 0) {
    restrictedUpdate.updatedAt = serverTimestamp();
    batch.set(restrictedProfileRef(treeId, personId), restrictedUpdate, { merge: true });
    writes += 1;
  }
  if (writes === 0) return;
  await batch.commit();
}

export async function deletePerson(
  treeId: string,
  personId: string
): Promise<void> {
  const tree = await getTree(treeId);
  if (!tree) {
    throw new Error('Tree not found');
  }

  await removePersonRelationships(treeId, personId);
  await deletePersonAndSubcollections(treeId, personId, tree.userId);
  if (tree.rootPersonId === personId) {
    try {
      await updateTree(treeId, { rootPersonId: null });
    } catch {
      // The person is already gone; charts fall back to another root when this id is missing.
    }
  }
}

function sameDay(stored: unknown, next: Date | null | undefined): boolean {
  const prev = stored instanceof Timestamp ? stored.toDate() : null;
  if (!prev || !next) return !prev && !next;
  return (
    prev.getFullYear() === next.getFullYear() &&
    prev.getMonth() === next.getMonth() &&
    prev.getDate() === next.getDate()
  );
}

// Helper to convert Firestore timestamp to Date
export function timestampToDate(timestamp: Timestamp | null): Date | null {
  return timestamp ? timestamp.toDate() : null;
}
