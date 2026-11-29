/**
 * Seed the local Firebase emulators with a tree imported from GEDCOM, using
 * the same import code as the app. Also checks living-person privacy rules
 * by reading as a viewer.
 *
 *   npx firebase-tools emulators:start --only auth,firestore --project demo-opentree
 *   npm run emulator:seed                      # synthetic 3,050-person tree
 *   npm run emulator:seed -- "My Tree.ged"     # your own file
 *
 * Sign in at http://localhost:3000/login as owner@example.com / password123.
 */
import './emulator-env';
import { readFileSync } from 'node:fs';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { arrayUnion, doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from '../src/lib/firebase/config';
import { createTree, updateTree } from '../src/lib/firebase/firestore';
import { parseGedcomForImport } from '../src/lib/utils/gedcomImport';
import { commitGedcomImport } from '../src/lib/tree/commitGedcomImport';
import { generateSyntheticGedcom } from '../src/lib/gedcom/synthetic';

const AUTH_HOST = `http://${process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_HOST || '127.0.0.1'}:9099`;
const PROJECT = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID!;

async function markVerified(localId: string) {
  const res = await fetch(
    `${AUTH_HOST}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
      body: JSON.stringify({ localId, emailVerified: true }),
    }
  );
  if (!res.ok) throw new Error(`Could not verify ${localId}: ${await res.text()}`);
}

async function main() {
  const signInOrCreate = async (email: string, name: string) => {
    try {
      return (await signInWithEmailAndPassword(auth, email, 'password123')).user;
    } catch {
      const cred = await createUserWithEmailAndPassword(auth, email, 'password123');
      await updateProfile(cred.user, { displayName: name });
      await markVerified(cred.user.uid);
      await signOut(auth);
      return (await signInWithEmailAndPassword(auth, email, 'password123')).user;
    }
  };

  const file = process.argv[2];
  const text = file
    ? readFileSync(file, 'utf8')
    : generateSyntheticGedcom({ people: 3050, seed: 42 }).text;

  // Viewer account first, so the owner can share the tree with it.
  const viewer = await signInOrCreate('viewer@example.com', 'Vera Viewer');
  await signOut(auth);

  const owner = await signInOrCreate('owner@example.com', 'Steve Brown');
  await setDoc(doc(db, 'users', owner.uid), {
    email: 'owner@example.com',
    displayName: 'Steve Brown',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }).catch(() => undefined);

  const { plan, summary } = parseGedcomForImport(text);
  const treeName = file ? summary.treeName ?? 'Imported Tree' : 'Brown Family Tree (synthetic)';
  const treeId = await createTree(owner.uid, { name: treeName, description: `${summary.personCount} people imported from GEDCOM` });
  console.log(`Tree ${treeId}: importing ${summary.personCount} people, ~${summary.writes} writes…`);

  const started = Date.now();
  let lastLogged = 0;
  const { personIds } = await commitGedcomImport({
    treeId,
    plan,
    user: { uid: owner.uid, displayName: 'Steve Brown' },
    onProgress: ({ written, total, phase }) => {
      if (written - lastLogged >= 2000 || written === total) {
        lastLogged = written;
        console.log(`  ${phase.padEnd(13)} ${written}/${total}`);
      }
    },
  });
  console.log(`Imported in ${((Date.now() - started) / 1000).toFixed(1)}s`);

  // Root the tree on the person with the deepest known ancestry.
  const parents = new Map<string, string[]>();
  for (const r of plan.relationships) {
    if (r.type === 'parent-child') parents.set(r.person2Key, [...(parents.get(r.person2Key) ?? []), r.person1Key]);
  }
  const depthMemo = new Map<string, number>();
  const depth = (key: string, seen = new Set<string>()): number => {
    if (depthMemo.has(key)) return depthMemo.get(key)!;
    if (seen.has(key)) return 0;
    seen.add(key);
    const d = 1 + Math.max(0, ...(parents.get(key) ?? []).map((p) => depth(p, seen)));
    depthMemo.set(key, d);
    return d;
  };
  const root = [...plan.persons]
    .filter((p) => !p.isLiving)
    .sort((a, b) => depth(b.key) - depth(a.key))[0] ?? plan.persons[0];
  await updateTree(treeId, { rootPersonId: personIds.get(root.key)! });
  console.log(`Root person: ${root.firstName} ${root.lastName} (${depth(root.key)} generations)`);

  await setDoc(doc(db, 'trees', treeId, 'members', viewer.uid), {
    userId: viewer.uid,
    email: 'viewer@example.com',
    displayName: 'Vera Viewer',
    accessLevel: 'viewer',
    addedBy: owner.uid,
    addedAt: serverTimestamp(),
  });
  await updateDoc(doc(db, 'trees', treeId), { memberIds: arrayUnion(viewer.uid), updatedAt: serverTimestamp() });
  await signOut(auth);

  // Privacy check: the viewer can read deceased details but not living ones.
  await signInWithEmailAndPassword(auth, 'viewer@example.com', 'password123');
  const livingKey = plan.persons.find((p) => p.isLiving)?.key;
  const deceasedKey = plan.persons.find((p) => !p.isLiving)?.key;
  const tryRead = async (key: string | undefined, docId: string) => {
    if (!key) return 'n/a';
    try {
      await getDoc(doc(db, 'trees', treeId, 'persons', personIds.get(key)!, 'restricted', docId));
      return 'allowed';
    } catch (err) {
      return (err as { code?: string }).code ?? 'error';
    }
  };
  console.log('Viewer privacy check:');
  console.log(`  living person profile:     ${await tryRead(livingKey, 'profile')}`);
  console.log(`  living person genealogy:   ${await tryRead(livingKey, 'genealogy')}`);
  console.log(`  deceased person profile:   ${await tryRead(deceasedKey, 'profile')}`);
  console.log(`  deceased person genealogy: ${await tryRead(deceasedKey, 'genealogy')}`);
  await signOut(auth);

  console.log(`\nOpen http://localhost:3000/tree/${treeId}`);
  console.log('Owner:  owner@example.com / password123');
  console.log('Viewer: viewer@example.com / password123');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
