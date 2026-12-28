type Env = Record<string, string | undefined>;

/**
 * Which kind of money this deployment deals in. The preview and production
 * share one database, so a test payment made on the preview must never be
 * spendable in production.
 */
export function stripeMode(env: Env = process.env): { live: boolean; /** Test credits can be used here. */ testCredits: boolean; /** Test keys on the production site: nothing is sold. */ misplaced: boolean } {
  const key = env.STRIPE_SECRET_KEY ?? '';
  const live = /^(sk|rk)_live_/.test(key);
  const production = env.VERCEL_ENV === 'production';
  return { live, testCredits: key !== '' && !live && !production, misplaced: key !== '' && !live && production };
}
