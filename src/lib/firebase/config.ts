import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';
import { connectStorageEmulator, getStorage, type FirebaseStorage } from 'firebase/storage';

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

/** Local development against `firebase emulators:start` (see README). */
export const useEmulators = process.env.NEXT_PUBLIC_FIREBASE_USE_EMULATORS === 'true';

/** Parse `host:port` from the emulator hub env, falling back to the default host and port. */
function splitHostPort(value: string | undefined, fallbackHost: string, fallbackPort: number): [string, number] {
  if (!value) return [fallbackHost, fallbackPort];
  const idx = value.lastIndexOf(':');
  const port = Number(value.slice(idx + 1));
  if (idx <= 0 || !Number.isInteger(port)) return [fallbackHost, fallbackPort];
  return [value.slice(0, idx), port];
}

function initFirebase(): { app: FirebaseApp; auth: Auth; db: Firestore; storage: FirebaseStorage } | null {
  if (!firebaseConfig.apiKey) return null;
  const isFirstInit = getApps().length === 0;
  const app = isFirstInit ? initializeApp(firebaseConfig) : getApps()[0];
  const auth = getAuth(app);
  const db = getFirestore(app);
  const storage = getStorage(app);
  if (useEmulators && isFirstInit) {
    const host = process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_HOST || '127.0.0.1';
    const [authHost, authPort] = splitHostPort(process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST, host, 9099);
    const [fsHost, fsPort] = splitHostPort(process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST, host, 8080);
    connectAuthEmulator(auth, `http://${authHost}:${authPort}`, { disableWarnings: true });
    connectFirestoreEmulator(db, fsHost, fsPort);
    connectStorageEmulator(storage, host, 9199);
  }
  return { app, auth, db, storage };
}

const firebase = initFirebase();

/** False when the NEXT_PUBLIC_FIREBASE_* variables are missing from this build. */
export const isFirebaseConfigured = firebase !== null;

export const FIREBASE_NOT_CONFIGURED_MESSAGE =
  'Firebase is not configured on this deployment (the NEXT_PUBLIC_FIREBASE_* environment variables are missing), so sign-in and tree data are unavailable.';

/** The Firebase client, or a clear error instead of a crash on an undefined client. */
export function requireFirebase(): { app: FirebaseApp; auth: Auth; db: Firestore; storage: FirebaseStorage } {
  if (!firebase) throw new Error(FIREBASE_NOT_CONFIGURED_MESSAGE);
  return firebase;
}

export const auth = firebase?.auth as Auth;
export const db = firebase?.db as Firestore;
export const storage = firebase?.storage as FirebaseStorage;
