'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import {
  subscribeToAuthChanges,
  isUserEmailVerified,
  ensureOwnUserDoc,
  ensureUserDirectory,
  clearStoredProfilePhotoUrl,
} from '@/lib/firebase/auth';
import { resolvePendingInvitesForUser } from '@/lib/firebase/members';
import { syncAuthSessionCookieSafe } from '@/lib/auth/session';
import { useAuthStore } from '@/lib/stores/authStore';
import type { User } from '@/lib/types';
import { FIREBASE_NOT_CONFIGURED_MESSAGE, isFirebaseConfigured } from '@/lib/firebase/config';

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const { setUser, setEmailVerified, setInitialized } = useAuthStore();
  const resolvingInvitesRef = useRef(false);

  useEffect(() => {
    const unsubscribe = subscribeToAuthChanges((firebaseUser) => {
      if (firebaseUser) {
        const appUser: User = {
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          displayName: firebaseUser.displayName,
          photoURL: firebaseUser.photoURL,
        };
        const verified = isUserEmailVerified(firebaseUser);
        setUser(appUser);
        setEmailVerified(verified);
        syncAuthSessionCookieSafe(appUser, verified);

        // Unverified email/password tokens omit the email claim, so profile
        // reads and directory writes are denied. Do them after verification.
        if (verified) {
          void ensureOwnUserDoc(firebaseUser).catch(() => {
            // Profile creation must not block an already verified session.
          });
          void ensureUserDirectory(firebaseUser).catch(() => {
            // Directory lookup is best-effort and must not block sign-in.
          });
          void clearStoredProfilePhotoUrl(firebaseUser.uid).catch(() => {
            // Removing a legacy photo URL must not block sign-in.
          });
        }

        if (verified && firebaseUser.email && !resolvingInvitesRef.current) {
          resolvingInvitesRef.current = true;
          void resolvePendingInvitesForUser(
            firebaseUser.uid,
            firebaseUser.email,
            firebaseUser.displayName
          )
            .catch(() => {
              // Non-blocking — invite resolution must not break auth bootstrap
            })
            .finally(() => {
              resolvingInvitesRef.current = false;
            });
        }
      } else {
        setUser(null);
        setEmailVerified(false);
        syncAuthSessionCookieSafe(null, false);
      }
      setInitialized(true);
    });

    return () => unsubscribe();
  }, [setUser, setEmailVerified, setInitialized]);

  return (
    <>
      {!isFirebaseConfigured && <FirebaseNotConfiguredBanner />}
      {children}
    </>
  );
}

/** Shown on every page when the build has no Firebase config, instead of crashing. */
function FirebaseNotConfiguredBanner() {
  return (
    <div
      role="status"
      data-testid="firebase-not-configured"
      className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
    >
      <strong>Not configured.</strong> {FIREBASE_NOT_CONFIGURED_MESSAGE} See README → Environment variables.
    </div>
  );
}
