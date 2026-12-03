import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

/**
 * Firebase Admin (Firestore only) for server routes; never imported by client
 * code. ID tokens are verified in ./verifyIdToken, not with firebase-admin/auth.
 * Production uses a service account from FIREBASE_ADMIN_CLIENT_EMAIL and
 * FIREBASE_ADMIN_PRIVATE_KEY. Local development against the emulators needs
 * no credentials: firebase-admin honours FIRESTORE_EMULATOR_HOST.
 */
function adminApp(): App {
  const existing = getApps().find((a) => a.name === 'opentree-admin');
  if (existing) return existing;
  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  // Vercel stores multi-line values fine, but keys pasted with literal "\n" are common.
  const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (clientEmail && privateKey) {
    return initializeApp({ credential: cert({ projectId, clientEmail, privateKey }), projectId }, 'opentree-admin');
  }
  if (process.env.FIRESTORE_EMULATOR_HOST && process.env.NODE_ENV !== 'production') {
    return initializeApp({ projectId }, 'opentree-admin');
  }
  throw new Error('Firebase Admin credentials are not configured');
}

export function firebaseProjectId(): string {
  return process.env.FIREBASE_ADMIN_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || '';
}

export function adminDb() {
  return getFirestore(adminApp());
}
