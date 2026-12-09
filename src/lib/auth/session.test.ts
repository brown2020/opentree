import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/lib/stores/authStore';

vi.mock('@/lib/firebase/auth', () => ({
  isUserEmailVerified: vi.fn(() => true),
  getCurrentUser: vi.fn(() => null),
  signOut: vi.fn(async () => undefined),
}));

describe('syncAuthSessionCookie', () => {
  beforeEach(() => {
    useAuthStore.setState({
      user: null,
      emailVerified: false,
      loading: false,
      initialized: true,
    });
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      location: { assign: vi.fn(), replace: vi.fn() },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }))
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('posts verified state for a verified user', async () => {
    const { syncAuthSessionCookie } = await import('./session');
    await syncAuthSessionCookie(
      {
        uid: 'u1',
        email: 'a@b.com',
        displayName: 'A',
        photoURL: null,
      },
      true
    );

    expect(fetch).toHaveBeenCalledWith(
      '/api/session',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        body: JSON.stringify({ state: 'verified' }),
      })
    );
  });

  it('posts cleared state when user is null', async () => {
    const { syncAuthSessionCookie } = await import('./session');
    await syncAuthSessionCookie(null, false);

    expect(fetch).toHaveBeenCalledWith(
      '/api/session',
      expect.objectContaining({
        body: JSON.stringify({ state: 'cleared' }),
      })
    );
  });

  it('rejects when the session API returns an error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('nope', { status: 500 }))
    );
    const { syncAuthSessionCookie } = await import('./session');
    await expect(syncAuthSessionCookie(null, false)).rejects.toThrow(
      /Session sync failed/
    );
  });

  it('rejects when the session request times out', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      })
    );
    // Re-bind window timers to fake timers after enabling them.
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      location: { assign: vi.fn(), replace: vi.fn() },
    });

    const { syncAuthSessionCookie } = await import('./session');
    const pending = syncAuthSessionCookie(null, false);
    const assertion = expect(pending).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(9000);
    await assertion;
  });
});

describe('pathAfterSessionSync', () => {
  it('stays on the auth page when the cookie was not stored', async () => {
    const { pathAfterSessionSync } = await import('./session');
    expect(pathAfterSessionSync(true, false)).toBeNull();
    expect(pathAfterSessionSync(false, false)).toBeNull();
  });

  it('sends a verified session home and an unverified session to verify-email', async () => {
    const { pathAfterSessionSync } = await import('./session');
    expect(pathAfterSessionSync(true, true)).toBe('/');
    expect(pathAfterSessionSync(false, true)).toBe('/verify-email');
  });
});

describe('waitForAuthHydration', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves immediately when already hydrated with a user', async () => {
    useAuthStore.setState({
      user: {
        uid: 'u1',
        email: 'a@b.com',
        displayName: 'A',
        photoURL: null,
      },
      emailVerified: true,
      loading: false,
      initialized: true,
    });
    const { waitForAuthHydration } = await import('./session');
    await expect(waitForAuthHydration(100)).resolves.toBeUndefined();
  });

  it('rejects on timeout when no user appears', async () => {
    useAuthStore.setState({
      user: null,
      emailVerified: false,
      loading: true,
      initialized: false,
    });
    const { waitForAuthHydration } = await import('./session');
    await expect(waitForAuthHydration(50)).rejects.toThrow(/timeout/);
  });
});

describe('syncAuthSessionCookie deduplication', () => {
  const user = { uid: 'u1', email: 'a@b.com', displayName: 'A', photoURL: null };
  let storage: Map<string, string>;

  beforeEach(async () => {
    storage = new Map();
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      location: { assign: vi.fn(), replace: vi.fn() },
      sessionStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => void storage.set(k, v),
        removeItem: (k: string) => void storage.delete(k),
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }))
    );
    const { resetSessionSyncCache } = await import('./session');
    resetSessionSyncCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends one request when AuthProvider, a guard, and the sign-in helper sync at once', async () => {
    const { syncAuthSessionCookie } = await import('./session');
    await Promise.all([
      syncAuthSessionCookie(user, true),
      syncAuthSessionCookie(user, true, { force: true }),
      syncAuthSessionCookie(user, true),
    ]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('skips the repeat after a hard navigation, but a guard can force it', async () => {
    const { syncAuthSessionCookie } = await import('./session');
    await syncAuthSessionCookie(null, false);
    await syncAuthSessionCookie(null, false);
    expect(fetch).toHaveBeenCalledTimes(1);
    await syncAuthSessionCookie(null, false, { force: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('posts again for a different state or once the reuse window has passed', async () => {
    const { syncAuthSessionCookie, SESSION_SYNC_REUSE_MS } = await import('./session');
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    await syncAuthSessionCookie(user, true);
    await syncAuthSessionCookie(null, false);
    expect(fetch).toHaveBeenCalledTimes(2);
    clock.mockReturnValue(now + SESSION_SYNC_REUSE_MS + 1);
    await syncAuthSessionCookie(null, false);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('retries after a failed request instead of trusting it', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response('nope', { status: 500 }))
        .mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    );
    const { syncAuthSessionCookie } = await import('./session');
    await expect(syncAuthSessionCookie(user, true)).rejects.toThrow(/Session sync failed/);
    await syncAuthSessionCookie(user, true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
