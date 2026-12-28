import { describe, expect, it } from 'vitest';
import { stripeMode } from './stripeMode';

// Joined here so that no scanner mistakes these for real keys.
const key = (kind: string, mode: string) => [kind, mode, 'x'].join('_');

describe('stripeMode', () => {
  it('counts test credits only away from production', () => {
    expect(stripeMode({ STRIPE_SECRET_KEY: key('sk', 'test'), VERCEL_ENV: 'preview' })).toEqual({ live: false, testCredits: true, misplaced: false });
    expect(stripeMode({ STRIPE_SECRET_KEY: key('sk', 'test') })).toMatchObject({ testCredits: true });
    expect(stripeMode({ STRIPE_SECRET_KEY: key('sk', 'live'), VERCEL_ENV: 'production' })).toEqual({ live: true, testCredits: false, misplaced: false });
    expect(stripeMode({ STRIPE_SECRET_KEY: key('rk', 'live'), VERCEL_ENV: 'preview' })).toMatchObject({ testCredits: false });
  });

  it('refuses test keys in production, and counts nothing without a key', () => {
    expect(stripeMode({ STRIPE_SECRET_KEY: key('sk', 'test'), VERCEL_ENV: 'production' })).toEqual({ live: false, testCredits: false, misplaced: true });
    expect(stripeMode({})).toEqual({ live: false, testCredits: false, misplaced: false });
  });
});
