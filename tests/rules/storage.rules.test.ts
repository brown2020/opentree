/**
 * Storage rules for tree media, run against the Auth, Firestore, and Storage
 * emulators (`npm run test:rules`). Seed data is written with firebase-admin,
 * which bypasses rules on the emulators; every assertion goes through the
 * client SDK as a real signed-in (or signed-out) user.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import {
  connectStorageEmulator,
  deleteObject,
  getBytes,
  getStorage,
  listAll,
  ref,
  uploadBytes,
  type FirebaseStorage,
} from 'firebase/storage';
import { deleteApp as deleteAdminApp, initializeApp as initializeAdminApp, type App } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { getStorage as getAdminStorage } from 'firebase-admin/storage';

const PROJECT = process.env.GCLOUD_PROJECT ?? 'demo-opentree';
const BUCKET = `${PROJECT}.appspot.com`;
const [AUTH_HOST, AUTH_PORT] = hostPort(process.env.FIREBASE_AUTH_EMULATOR_HOST, 9099);
const [STORAGE_HOST, STORAGE_PORT] = hostPort(process.env.FIREBASE_STORAGE_EMULATOR_HOST, 9199);
const RUN = Date.now().toString(36);
const TREE = `rules-tree-${RUN}`;
const PERSON = `rules-person-${RUN}`;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9]);

function hostPort(value: string | undefined, fallback: number): [string, number] {
  const [host, port] = (value ?? '').split(':');
  return [host || '127.0.0.1', Number(port) || fallback];
}

if (!PROJECT.startsWith('demo-')) throw new Error(`Refusing to run rules tests against "${PROJECT}".`);

interface Actor {
  app: FirebaseApp;
  storage: FirebaseStorage;
  uid: string | null;
}

const apps: FirebaseApp[] = [];
async function actor(name: string, signUp: boolean): Promise<Actor> {
  const app = initializeApp(
    { apiKey: 'demo-api-key', projectId: PROJECT, storageBucket: BUCKET, appId: `demo-${name}` },
    `${name}-${RUN}`,
  );
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${AUTH_HOST}:${AUTH_PORT}`, { disableWarnings: true });
  const storage = getStorage(app);
  connectStorageEmulator(storage, STORAGE_HOST, STORAGE_PORT);
  if (!signUp) return { app, storage, uid: null };
  const cred = await createUserWithEmailAndPassword(auth, `${name}-${RUN}@example.com`, 'rules-test-password');
  return { app, storage, uid: cred.user.uid };
}

let admin: App;
let owner: Actor;
let editor: Actor;
let viewer: Actor;
let stranger: Actor;
let guest: Actor;

const folder = (type: 'photos' | 'documents', ownerId = owner.uid) =>
  `users/${ownerId}/trees/${TREE}/persons/${PERSON}/${type}`;

async function seedFile(path: string, contentType: string): Promise<void> {
  await getAdminStorage(admin).bucket(BUCKET).file(path).save(Buffer.from(JPEG), { contentType });
}

async function fileExists(path: string): Promise<boolean> {
  const [exists] = await getAdminStorage(admin).bucket(BUCKET).file(path).exists();
  return exists;
}

const denied = (promise: Promise<unknown>) => expect(promise).rejects.toMatchObject({ code: 'storage/unauthorized' });

beforeAll(async () => {
  admin = initializeAdminApp({ projectId: PROJECT, storageBucket: BUCKET }, `admin-${RUN}`);
  [owner, editor, viewer, stranger, guest] = await Promise.all([
    actor('owner', true),
    actor('editor', true),
    actor('viewer', true),
    actor('stranger', true),
    actor('guest', false),
  ]);

  const db = getAdminFirestore(admin);
  const tree = db.doc(`trees/${TREE}`);
  await tree.set({
    userId: owner.uid,
    name: 'Rules test tree',
    description: '',
    isPublic: false,
    memberIds: [editor.uid, viewer.uid],
    rootPersonId: null,
  });
  await tree.collection('members').doc(editor.uid!).set({ userId: editor.uid, accessLevel: 'editor' });
  await tree.collection('members').doc(viewer.uid!).set({ userId: viewer.uid, accessLevel: 'viewer' });
  // Deceased, so the viewer may read the files; listing must still be refused.
  await tree.collection('persons').doc(PERSON).set({ firstName: 'Rules', lastName: 'Test', gender: 'unknown', isLiving: false });

  await seedFile(`${folder('photos')}/p1.jpg`, 'image/jpeg');
  await seedFile(`${folder('documents')}/d1.pdf`, 'application/pdf');
});

afterAll(async () => {
  await Promise.all(apps.map((app) => deleteApp(app)));
  if (admin) await deleteAdminApp(admin);
});

describe('tree media folders: list', () => {
  it('lets the tree owner list photos and documents', async () => {
    const photos = await listAll(ref(owner.storage, folder('photos')));
    const documents = await listAll(ref(owner.storage, folder('documents')));
    expect(photos.items.map((i) => i.name)).toEqual(['p1.jpg']);
    expect(documents.items.map((i) => i.name)).toEqual(['d1.pdf']);
  });

  it('lets an editor list, since editors may delete tree media', async () => {
    const photos = await listAll(ref(editor.storage, folder('photos')));
    expect(photos.items.map((i) => i.name)).toEqual(['p1.jpg']);
  });

  it('refuses a signed-out user, a different user, and a viewer', async () => {
    for (const who of [guest, stranger, viewer]) {
      await denied(listAll(ref(who.storage, folder('photos'))));
      await denied(listAll(ref(who.storage, folder('documents'))));
    }
  });

  it('refuses listing a folder whose path owner is not the tree owner', async () => {
    await denied(listAll(ref(editor.storage, folder('photos', editor.uid))));
  });

  it('lets the owner list an empty media folder', async () => {
    const empty = await listAll(ref(owner.storage, `users/${owner.uid}/trees/${TREE}/persons/no-media-${RUN}/photos`));
    expect(empty.items).toEqual([]);
  });

  it('refuses listing folders other than photos and documents', async () => {
    await denied(listAll(ref(owner.storage, `users/${owner.uid}/trees/${TREE}/persons/${PERSON}/other`)));
  });

  it('refuses listing above the media folder', async () => {
    await denied(listAll(ref(owner.storage, `users/${owner.uid}/trees/${TREE}/persons/${PERSON}`)));
  });
});

describe('tree media files: read, write, and delete are unchanged', () => {
  it('keeps reads to the owner and members for a deceased person', async () => {
    const path = `${folder('photos')}/p1.jpg`;
    await expect(getBytes(ref(viewer.storage, path))).resolves.toBeInstanceOf(ArrayBuffer);
    await denied(getBytes(ref(stranger.storage, path)));
    await denied(getBytes(ref(guest.storage, path)));
  });

  it('refuses uploads and deletes from a viewer, a different user, and a signed-out user', async () => {
    const path = `${folder('photos')}/p1.jpg`;
    for (const who of [viewer, stranger, guest]) {
      await denied(uploadBytes(ref(who.storage, `${folder('photos')}/new.jpg`), JPEG, { contentType: 'image/jpeg' }));
      await denied(deleteObject(ref(who.storage, path)));
    }
    expect(await fileExists(path)).toBe(true);
  });

  it('lets an editor delete a file', async () => {
    const path = `${folder('photos')}/editor.jpg`;
    await seedFile(path, 'image/jpeg');
    await deleteObject(ref(editor.storage, path));
    expect(await fileExists(path)).toBe(false);
  });

  it('lets the owner list and then delete everything in both folders', async () => {
    for (const type of ['photos', 'documents'] as const) {
      const { items } = await listAll(ref(owner.storage, folder(type)));
      expect(items.length).toBeGreaterThan(0);
      await Promise.all(items.map((item) => deleteObject(item)));
      expect((await listAll(ref(owner.storage, folder(type)))).items).toEqual([]);
    }
  });
});
