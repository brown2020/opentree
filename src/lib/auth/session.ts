import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { useAuthStore } from '@/lib/stores/authStore';
import { isUserEmailVerified, getCurrentUser, signOut } from '@/lib/firebase/auth';
import type { User } from '@/lib/types';

export const AUTH_COOKIE = 'ot-auth';
export const AUTH_COOKIE_VERIFIED = '1';
export const AUTH_COOKIE_PENDING = 'pending';

const SESSION_SYNC_TIMEOUT_MS = 8000;
const AUTH_HYDRATION_TIMEOUT_MS = 5000;

function toAppUser(firebaseUser: NonNullable<ReturnType<typeof getCurrentUser>>): User {
  return {
    uid: firebaseUser.uid,
    email: firebaseUser.email,
    displayName: firebaseUser.displayName,
    photoURL: firebaseUser.photoURL,
  };
}

type SessionState = 'verified' | 'pending' | 'cleared';

/**
 * A sign-in or sign-out reaches this from AuthProvider, the route guards, and the
 * sign-in / sign-out helpers, then again from AuthProvider after the hard navigation.
 * A repeat of the last stored state within this window is skipped.
 */
export const SESSION_SYNC_REUSE_MS = 10_000;
const LAST_SYNC_KEY = 'ot-session-sync';

const inFlight = new Map<SessionState, Promise<void>>();

function readLastSync(): { state: SessionState; at: number } | null {
  try {
    const raw = window.sessionStorage?.getItem(LAST_SYNC_KEY);
    return raw ? (JSON.parse(raw) as { state: SessionState; at: number }) : null;
  } catch {
    return null;
  }
}

function writeLastSync(state: SessionState | null): void {
  try {
    if (state) window.sessionStorage?.setItem(LAST_SYNC_KEY, JSON.stringify({ state, at: Date.now() }));
    else window.sessionStorage?.removeItem(LAST_SYNC_KEY);
  } catch {
    // Storage can be unavailable (private mode); every call then posts.
  }
}

/** Test hook: forget in-flight and recently stored session states. */
export function resetSessionSyncCache(): void {
  inFlight.clear();
  writeLastSync(null);
}

/**
 * Sync session marker via HttpOnly cookie API (proxy route gate).
 * Awaitable so sign-in / sign-out can wait for the cookie before navigating.
 * Rejects on network failure or timeout so callers can surface errors.
 * Concurrent calls for the same state share one request. `force` skips only the
 * recently-stored shortcut, for guards that run because the cookie looks wrong.
 */
export async function syncAuthSessionCookie(
  user: User | null,
  emailVerified: boolean,
  options: { force?: boolean } = {}
): Promise<void> {
  if (typeof window === 'undefined') return;

  const state: SessionState = !user ? 'cleared' : emailVerified ? 'verified' : 'pending';
  const pending = inFlight.get(state);
  if (pending) return pending;

  const last = readLastSync();
  if (!options.force && last?.state === state && Date.now() - last.at < SESSION_SYNC_REUSE_MS) {
    return;
  }

  writeLastSync(null);
  const request = postSessionState(state).then(
    () => writeLastSync(state),
    (err) => {
      writeLastSync(null);
      throw err;
    }
  );
  inFlight.set(state, request);
  try {
    await request;
  } finally {
    inFlight.delete(state);
  }
}

async function postSessionState(state: SessionState): Promise<void> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), SESSION_SYNC_TIMEOUT_MS);

  try {
    const res = await fetch('/api/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ state }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Session sync failed (${res.status})`);
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Session sync timed out');
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Session sync timed out');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

/** Best-effort cookie sync for AuthProvider — never throws. */
export function syncAuthSessionCookieSafe(
  user: User | null,
  emailVerified: boolean
): void {
  void syncAuthSessionCookie(user, emailVerified).catch(() => {
    /* non-blocking; proxy may lag until next navigation */
  });
}

/** Wait until Firebase auth state has hydrated the Zustand store with a user. */
export function waitForAuthHydration(
  timeoutMs = AUTH_HYDRATION_TIMEOUT_MS
): Promise<void> {
  const { initialized, user } = useAuthStore.getState();
  if (initialized && user) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      unsub();
      reject(new Error('Auth hydration timeout'));
    }, timeoutMs);

    const unsub = useAuthStore.subscribe((state) => {
      if (state.initialized && state.user) {
        clearTimeout(timer);
        unsub();
        resolve();
      }
    });
  });
}

/** Wait until the store reports signed-out (user null) after sign-out. */
export function waitForSignedOut(
  timeoutMs = AUTH_HYDRATION_TIMEOUT_MS
): Promise<void> {
  const { initialized, user } = useAuthStore.getState();
  if (initialized && !user) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      unsub();
      reject(new Error('Sign-out hydration timeout'));
    }, timeoutMs);

    const unsub = useAuthStore.subscribe((state) => {
      if (state.initialized && !state.user) {
        clearTimeout(timer);
        unsub();
        resolve();
      }
    });
  });
}

/**
 * Where to send a signed-in guest after the session cookie is stored.
 * A failed cookie write must stay put so the proxy does not bounce /login ↔ /.
 */
export function pathAfterSessionSync(
  emailVerified: boolean,
  cookieSynced: boolean
): '/' | '/verify-email' | null {
  if (!cookieSynced) return null;
  return emailVerified ? '/' : '/verify-email';
}

function hardNavigate(path: string): void {
  if (typeof window === 'undefined') return;
  window.location.assign(path);
}

/**
 * Navigate after sign-in once the auth store + session cookie reflect the new session.
 * Uses a full navigation so the proxy middleware sees the updated HttpOnly cookie.
 */
export async function navigateAfterSignIn(
  _router?: AppRouterInstance
): Promise<void> {
  const firebaseUser = getCurrentUser();
  const firebaseVerified = isUserEmailVerified(firebaseUser);

  try {
    await waitForAuthHydration();
  } catch {
    // Proceed — cookie sync below may still succeed from Firebase user.
  }

  const { user, emailVerified } = useAuthStore.getState();
  const appUser = user ?? (firebaseUser ? toAppUser(firebaseUser) : null);
  const verified = user ? emailVerified : firebaseVerified;

  if (!appUser) {
    throw new Error('Sign-in succeeded but no user session was established');
  }

  try {
    await syncAuthSessionCookie(appUser, verified);
  } catch {
    // Still navigate; client guards will re-sync if needed.
  }

  hardNavigate(verified ? '/' : '/verify-email');
}

/**
 * Sign out, clear the HttpOnly session cookie, then hard-navigate to login.
 * Prevents AuthGuard spinner hangs when soft navigation races the cookie clear.
 */
export async function completeClientSignOut(): Promise<void> {
  await signOut();

  try {
    await waitForSignedOut();
  } catch {
    // Store may already be clear or AuthProvider lagged — still clear cookie.
  }

  try {
    await syncAuthSessionCookie(null, false);
  } catch {
    // Continue to login even if cookie clear timed out.
  }

  hardNavigate('/login');
}
