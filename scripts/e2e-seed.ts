/**
 * Seed the Firebase Auth/Firestore emulators for the local Playwright run.
 * Signs in as the throwaway E2E account and creates the QA tree
 * (Annie, child of Bob and Carol, who are spouses) with the app's own
 * GEDCOM import code. Emulator only: refuses any non-demo project.
 */
import './emulator-env';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../src/lib/firebase/config';
import { createTree, updateTree } from '../src/lib/firebase/firestore';
import { uploadPhoto } from '../src/lib/firebase/storage';
import { parseGedcomForImport } from '../src/lib/utils/gedcomImport';
import { commitGedcomImport } from '../src/lib/tree/commitGedcomImport';
import { suggestHomePerson } from '../src/lib/gedcom/importPlan';

const GEDCOM = [
  '0 HEAD',
  '1 GEDC',
  '2 VERS 5.5.1',
  '1 CHAR UTF-8',
  '0 @I1@ INDI',
  '1 NAME Annie /Quinn/',
  '1 SEX F',
  '1 BIRT',
  '2 DATE 12 MAR 1990',
  '1 FAMC @F1@',
  '0 @I2@ INDI',
  '1 NAME Bob /Quinn/',
  '1 SEX M',
  '1 BIRT',
  '2 DATE 4 JUN 1960',
  '1 FAMS @F1@',
  '0 @I3@ INDI',
  '1 NAME Carol /Quinn/',
  '1 SEX F',
  '1 BIRT',
  '2 DATE 9 SEP 1962',
  '1 FAMS @F1@',
  '0 @F1@ FAM',
  '1 HUSB @I2@',
  '1 WIFE @I3@',
  '1 CHIL @I1@',
  '1 MARR',
  '2 DATE 1 JUL 1985',
  '0 TRLR',
].join('\n');

const SEED_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function main() {
  const project = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? '';
  if (!project.startsWith('demo-')) throw new Error(`Refusing to seed non-demo project "${project}".`);
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  if (!email || !password) throw new Error('E2E_EMAIL and E2E_PASSWORD are required.');
  const user = (await signInWithEmailAndPassword(auth, email, password)).user;
  const { plan } = parseGedcomForImport(GEDCOM);
  const treeId = await createTree(user.uid, {
    name: process.env.E2E_TREE_NAME ?? 'QA Tree 1102b',
    description: 'Seeded for the local Playwright run',
  });
  const { personIds } = await commitGedcomImport({
    treeId,
    plan,
    user: { uid: user.uid, displayName: user.displayName },
  });
  const homeKey = suggestHomePerson(plan) ?? plan.persons[0].key;
  await updateTree(treeId, { rootPersonId: personIds.get(homeKey)! });
  await seedBobPhoto(user.uid, treeId, personIds.get(plan.persons.find((p) => p.firstName === 'Bob')!.key)!);
  process.exit(0);
}

/**
 * One photo for the photo-viewer test. The file goes to the Storage emulator,
 * but Firestore rules only accept production Storage URLs, so the record uses
 * the production URL shape for the same object (the image itself won't load).
 */
async function seedBobPhoto(ownerId: string, treeId: string, personId: string): Promise<void> {
  const png = new File([Buffer.from(SEED_PNG_BASE64, 'base64')], 'seed.png', { type: 'image/png' });
  const { storagePath } = await uploadPhoto(ownerId, treeId, personId, png, 'e2e-seed-photo');
  await addDoc(collection(db, 'trees', treeId, 'persons', personId, 'photos'), {
    url: `https://firebasestorage.googleapis.com/v0/b/${process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET}/o/${encodeURIComponent(storagePath)}?alt=media`,
    thumbnailUrl: null,
    caption: 'E2E viewer photo',
    date: null,
    isProfilePhoto: false,
    storagePath,
    createdAt: serverTimestamp(),
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
