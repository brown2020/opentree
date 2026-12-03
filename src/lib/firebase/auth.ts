import { deleteCookie } from "cookies-next";

import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  sendPasswordResetEmail,
  sendEmailVerification,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink as firebaseSignInWithEmailLink,
  signInWithPopup,
  GoogleAuthProvider,
  updateProfile,
  onAuthStateChanged,
  reload,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  updateDoc,
  deleteField,
  serverTimestamp,
  runTransaction,
} from 'firebase/firestore';
import { rememberVerificationEmailSent } from '@/lib/auth/verificationNotice';
import { db, isFirebaseConfigured, requireFirebase } from './config';

const requireAuth = () => requireFirebase().auth;
import { verificationContinueUrl } from './authErrors';
import { deliverVerificationEmail } from './verificationEmail';

const googleProvider = new GoogleAuthProvider();

// ============ Email/Password Auth ============

export async function signUp(
  email: string,
  password: string,
  displayName: string
): Promise<FirebaseUser> {
  const { user } = await createUserWithEmailAndPassword(requireAuth(), email, password);

  await updateProfile(user, { displayName });

  // Profile and directory docs wait until the email is verified. Writing them
  // now fails: the ID token omits email until then, and /verify-email would
  // surface that Firestore denial.
  await sendVerificationEmail(user);

  return user;
}

export async function signIn(
  email: string,
  password: string
): Promise<FirebaseUser> {
  const { user } = await signInWithEmailAndPassword(requireAuth(), email, password);
  return user;
}

export async function signOut(): Promise<void> {
  // Explicitly delete auth cookies before signing out
  deleteCookie("authToken", { path: "/" });
  deleteCookie("__session", { path: "/" });

  // Clear localStorage auth artifacts
  if (typeof window !== "undefined") {
    window.localStorage.removeItem("emailForSignIn");
  }

  if (isFirebaseConfigured) await firebaseSignOut(requireAuth());
}

// ============ Google Auth ============

export async function signInWithGoogle(): Promise<FirebaseUser> {
  const { user } = await signInWithPopup(requireAuth(), googleProvider);

  // Same profile create as the auth listener. A second full-document setDoc
  // is an update, and the rules reject createdAt changes.
  await Promise.all([ensureOwnUserDoc(user), ensureUserDirectory(user)]);

  return user;
}

// ============ Email Link (Passwordless) Auth ============

function getActionCodeSettings() {
  return {
    url: typeof window !== 'undefined' ? `${window.location.origin}/email-link` : '',
    handleCodeInApp: true,
  };
}

export async function sendEmailLinkSignIn(email: string): Promise<void> {
  await sendSignInLinkToEmail(requireAuth(), email, getActionCodeSettings());
  // Store email in localStorage for later retrieval
  if (typeof window !== 'undefined') {
    window.localStorage.setItem('emailForSignIn', email);
  }
}

export function isEmailLinkSignIn(link: string): boolean {
  if (!isFirebaseConfigured) return false;
  return isSignInWithEmailLink(requireAuth(), link);
}

export async function completeEmailLinkSignIn(
  email: string,
  link: string
): Promise<FirebaseUser> {
  const { user } = await firebaseSignInWithEmailLink(requireAuth(), email, link);

  // Clear stored email
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem('emailForSignIn');
  }

  // signInWithEmailLink verifies the address, but the ID token from that
  // response can still omit email / email_verified. userDirectory get is
  // denied for that token when the directory doc does not exist yet.
  await reload(user);
  await user.getIdToken(true);

  await Promise.all([ensureOwnUserDoc(user), ensureUserDirectory(user)]);

  return user;
}

function profileDisplayName(user: FirebaseUser, email: string): string {
  const fromProfile = user.displayName?.trim() ?? '';
  if (fromProfile) return fromProfile.slice(0, 100);
  const local = email.split('@')[0]?.trim() ?? '';
  return (local || 'User').slice(0, 100);
}

export async function ensureOwnUserDoc(user: FirebaseUser): Promise<void> {
  const email = user.email?.trim().toLowerCase() ?? '';
  if (!email) return;

  const userRef = doc(db, 'users', user.uid);
  const displayName = profileDisplayName(user, email);

  // Transaction so a parallel caller (auth listener + email-link completion)
  // cannot turn this create into an update that rewrites createdAt.
  await runTransaction(db, async (transaction) => {
    const snap = await transaction.get(userRef);
    if (snap.exists()) return;
    transaction.set(userRef, {
      email,
      displayName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
}

export async function ensureUserDirectory(user: FirebaseUser): Promise<void> {
  const email = user.email?.trim().toLowerCase() ?? '';
  if (!email) return;

  const directoryRef = doc(db, 'userDirectory', email);
  const displayName = user.displayName ?? null;

  await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(directoryRef);
    if (!existing.exists()) {
      transaction.set(directoryRef, {
        uid: user.uid,
        email,
        displayName,
      });
      return;
    }

    if (existing.data().uid === user.uid && existing.data().displayName !== displayName) {
      transaction.update(directoryRef, { displayName });
    }
  });
}

export async function clearStoredProfilePhotoUrl(uid: string): Promise<void> {
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  if (!snap.exists() || !Object.prototype.hasOwnProperty.call(snap.data(), 'photoURL')) return;
  await updateDoc(userRef, {
    photoURL: deleteField(),
    updatedAt: serverTimestamp(),
  });
}

export function getStoredEmailForSignIn(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem('emailForSignIn');
}

// ============ Email Verification ============

let verificationSend: Promise<void> | null = null;

export async function sendVerificationEmail(user: FirebaseUser): Promise<void> {
  if (verificationSend) return verificationSend;

  const continueUrl =
    typeof window === 'undefined' ? null : verificationContinueUrl(window.location.origin);
  const run = deliverVerificationEmail(user, continueUrl, sendEmailVerification).then(() => {
    rememberVerificationEmailSent();
  });
  verificationSend = run.finally(() => {
    verificationSend = null;
  });
  return verificationSend;
}

export async function refreshUserEmailVerified(): Promise<boolean> {
  const user = isFirebaseConfigured ? requireAuth().currentUser : null;
  if (!user) return false;

  await reload(user);
  return user.emailVerified;
}

export function isUserEmailVerified(user: FirebaseUser | null): boolean {
  if (!user) return false;
  // Google users are always verified
  const isGoogleUser = user.providerData.some(
    (provider) => provider.providerId === 'google.com'
  );
  return isGoogleUser || user.emailVerified;
}

// ============ Password Reset ============

export async function resetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(requireAuth(), email);
}

// ============ Auth State ============

export function subscribeToAuthChanges(
  callback: (user: FirebaseUser | null) => void
): () => void {
  if (!isFirebaseConfigured) {
    // No Firebase: report "signed out" once so guards and pages settle instead of crashing.
    queueMicrotask(() => callback(null));
    return () => {};
  }
  return onAuthStateChanged(requireAuth(), callback);
}

export function getCurrentUser(): FirebaseUser | null {
  return isFirebaseConfigured ? requireAuth().currentUser : null;
}
