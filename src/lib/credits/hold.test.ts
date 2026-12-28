import { describe, expect, it } from 'vitest';
import { memoryUsage } from '@/lib/researcher/testkit';
import { holdForWork, usableCredits } from './hold';
import { memoryCreditStore } from './memoryStore';

const setup = async ({ cap = 20, paid = false, free = 1000 } = {}) => {
  const credits = memoryCreditStore(free, { testMode: false });
  if (paid) await credits.syncPayment({ paymentIntentId: 'pi_1', userId: 'u', amountCents: 9999, currency: 'usd', credits: 10_000, live: true, refundedCents: 0, disputed: false }, 'confirm');
  const usage = memoryUsage(cap);
  const hold = (key: string, usd = 0.1, background = true) => holdForWork({ uid: 'u', key, credits: 20, usd, now: 0, background }, { credits, usage, capUsd: cap });
  return { credits, usage, hold };
};
const done = { credits: 20, costUsd: 0.08, inputTokens: 1, outputTokens: 1 };

describe('holding credits and budget for one request', () => {
  it('stops free use at the monthly cap and takes nothing', async () => {
    const { credits, hold } = await setup({ cap: 0.05 });
    expect(await hold('a')).toMatchObject({ ok: false, code: 'budget_exhausted' });
    expect(await credits.balance('u')).toBe(1000);
  });

  it('lets a buyer go on past the cap without spending the site’s allowance', async () => {
    const { credits, usage, hold } = await setup({ cap: 0, paid: true });
    const held = await hold('a');
    if (!held.ok) throw new Error(held.message);
    await held.close(done);
    expect(await usage.monthSpent(0)).toBe(0);
    expect(credits.wallet('u')).toMatchObject({ credits: 10_980, paid: 9980 });
    expect(credits.wallet('u').fundsUsd).toBeCloseTo(99.99 - 0.08);
  });

  it('falls back to bought credits when others take the last of the allowance at that moment', async () => {
    const { credits, usage, hold } = await setup({ cap: 0.1, paid: true });
    const [a, b] = await Promise.all([hold('a'), hold('b')]);
    expect([a.ok, b.ok]).toEqual([true, true]);
    expect([...usage.open.keys()]).toHaveLength(1);
    expect(credits.wallet('u').paid).toBe(9980);
  });

  it('charges nothing for failed work, and counts its cost where it belongs', async () => {
    const { credits, usage, hold } = await setup();
    const held = await hold('a');
    if (!held.ok) throw new Error(held.message);
    expect((await held.close({ ...done, credits: 0 })).returned).toBe(20);
    expect(await credits.balance('u')).toBe(1000);
    expect(await usage.monthSpent(0)).toBeCloseTo(0.08);
  });

  it('says how much can be used right now', () => {
    expect(usableCredits({ balance: 1000, paid: 0 }, 20, 200)).toBe(1000);
    expect(usableCredits({ balance: 1000, paid: 0 }, 0.5, 200)).toBe(100);
    expect(usableCredits({ balance: 11_000, paid: 10_000 }, -1, 200)).toBe(10_000);
  });
});
