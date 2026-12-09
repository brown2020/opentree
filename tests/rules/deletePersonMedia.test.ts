/**
 * Runs the app's own deletePerson as the tree owner against the Auth,
 * Firestore, and Storage emulators (`npm run test:rules`) and checks that the
 * person's photos and documents are gone. deletePersonFiles ignores list
 * errors, so a rules regression would otherwise leave media behind silently.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteApp as deleteAdminApp, initializeApp as initializeAdminApp, type App } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { getStorage as getAdminStorage } from 'firebase-admin/storage';

const PROJECT = process.env.GCLOUD_PROJECT ?? 'demo-opentree';
const BUCKET = `${PROJECT}.appspot.com`;
const RUN = Date.now().toString(36);
const TREE = `media-tree-${RUN}`;
const KEEP = `media-keep-${RUN}`;
const VICTIM = `media-victim-${RUN}`;
const REL = `media-rel-${RUN}`;

if (!PROJECT.startsWith('demo-')) throw new Error(`Refusing to run against "${PROJECT}".`);

// config.ts reads these when first imported, and connects the emulators only for the first app.
Object.assign(process.env, {
  NEXT_PUBLIC_FIREBASE_API_KEY: 'demo-api-key',
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: `${PROJECT}.firebaseapp.com`,
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: PROJECT,
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: BUCKET,
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: '0',
  NEXT_PUBLIC_FIREBASE_APP_ID: 'demo-app',
  NEXT_PUBLIC_FIREBASE_USE_EMULATORS: 'true',
  NEXT_PUBLIC_FIREBASE_EMULATOR_HOST: (process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? '127.0.0.1:9199').split(':')[0],
  NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099',
  NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080',
});

let admin: App;
let ownerId: string;

const mediaPath = (personId: string, file: string) => `users/${ownerId}/trees/${TREE}/persons/${personId}/${file}`;

async function seedFile(path: string, contentType: string): Promise<void> {
  await getAdminStorage(admin).bucket(BUCKET).file(path).save(Buffer.from('test-bytes'), { contentType });
}

async function fileExists(path: string): Promise<boolean> {
  const [exists] = await getAdminStorage(admin).bucket(BUCKET).file(path).exists();
  return exists;
}

beforeAll(async () => {
  const { auth } = await import('@/lib/firebase/config');
  const { createUserWithEmailAndPassword } = await import('firebase/auth');
  ownerId = (await createUserWithEmailAndPassword(auth, `media-owner-${RUN}@example.com`, 'rules-test-password')).user.uid;

  admin = initializeAdminApp({ projectId: PROJECT, storageBucket: BUCKET }, `media-admin-${RUN}`);
  const db = getAdminFirestore(admin);
  await db.doc(`trees/${TREE}`).set({
    userId: ownerId,
    name: 'Media delete tree',
    description: '',
    isPublic: false,
    memberIds: [],
    rootPersonId: VICTIM,
  });
  for (const id of [KEEP, VICTIM]) {
    await db.doc(`trees/${TREE}/persons/${id}`).set({ firstName: id, lastName: 'Test', gender: 'unknown', isLiving: false });
  }
  await db.doc(`trees/${TREE}/persons/${VICTIM}/photos/ph1`).set({ url: 'https://firebasestorage.googleapis.com/x', storagePath: mediaPath(VICTIM, 'photos/v1.jpg'), createdAt: new Date() });
  await db.doc(`trees/${TREE}/relationships/${REL}`).set({ type: 'spouse', person1Id: KEEP, person2Id: VICTIM, createdAt: new Date() });
  await seedFile(mediaPath(VICTIM, 'photos/v1.jpg'), 'image/jpeg');
  await seedFile(mediaPath(VICTIM, 'documents/v1.pdf'), 'application/pdf');
  await seedFile(mediaPath(KEEP, 'photos/k1.jpg'), 'image/jpeg');
});

afterAll(async () => {
  const { auth } = await import('@/lib/firebase/config');
  const { signOut } = await import('firebase/auth');
  await signOut(auth);
  if (admin) await deleteAdminApp(admin);
});

describe('deletePerson', () => {
  it('removes the person, their relationships, and their photos and documents in Storage', async () => {
    const { deletePerson } = await import('@/lib/firebase/firestore');
    await deletePerson(TREE, VICTIM);

    const db = getAdminFirestore(admin);
    expect(await fileExists(mediaPath(VICTIM, 'photos/v1.jpg'))).toBe(false);
    expect(await fileExists(mediaPath(VICTIM, 'documents/v1.pdf'))).toBe(false);
    expect((await db.doc(`trees/${TREE}/persons/${VICTIM}`).get()).exists).toBe(false);
    expect((await db.doc(`trees/${TREE}/persons/${VICTIM}/photos/ph1`).get()).exists).toBe(false);
    expect((await db.doc(`trees/${TREE}/relationships/${REL}`).get()).exists).toBe(false);
    expect((await db.doc(`trees/${TREE}`).get()).get('rootPersonId')).toBeNull();

    // Nobody else's media or records are touched.
    expect(await fileExists(mediaPath(KEEP, 'photos/k1.jpg'))).toBe(true);
    expect((await db.doc(`trees/${TREE}/persons/${KEEP}`).get()).exists).toBe(true);
  });
});
