import { afterEach, describe, expect, it, vi } from 'vitest';

const KEY = 'NEXT_PUBLIC_FIREBASE_API_KEY';

describe('without Firebase config', () => {
  const saved = process.env[KEY];
  afterEach(() => {
    process.env[KEY] = saved;
    vi.resetModules();
  });

  it('reports signed out instead of crashing, and auth actions fail with a clear message', async () => {
    delete process.env[KEY];
    vi.resetModules();
    const config = await import('./config');
    const auth = await import('./auth');
    expect(config.isFirebaseConfigured).toBe(false);
    expect(() => config.requireFirebase()).toThrow(config.FIREBASE_NOT_CONFIGURED_MESSAGE);

    const callback = vi.fn();
    const unsubscribe = auth.subscribeToAuthChanges(callback);
    await Promise.resolve();
    expect(callback).toHaveBeenCalledWith(null);
    expect(() => unsubscribe()).not.toThrow();

    expect(auth.getCurrentUser()).toBeNull();
    expect(auth.isEmailLinkSignIn('https://example.com/?mode=signIn')).toBe(false);
    await expect(auth.signIn('a@example.com', 'password1')).rejects.toThrow(/not configured/);
    await expect(auth.resetPassword('a@example.com')).rejects.toThrow(/not configured/);
  });

  it('is configured when the env is present', async () => {
    process.env[KEY] = 'test-api-key';
    vi.resetModules();
    expect((await import('./config')).isFirebaseConfigured).toBe(true);
  });
});
