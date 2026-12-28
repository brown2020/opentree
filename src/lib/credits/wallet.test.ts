import { describe, expect, it } from 'vitest';
import { memoryCreditStore } from './memoryStore';
import type { PaymentState } from './payments';
import { closeHold, HOLD_TTL_MS, openHold, readWallet, walletFields } from './wallet';

const pack = (over: Partial<PaymentState> = {}): PaymentState => ({ paymentIntentId: 'pi_live1', userId: 'u', amountCents: 9999, currency: 'usd', credits: 10_000, live: true, refundedCents: 0, disputed: false, ...over });
/** A store as production has it: test payments cannot be used. */
const live = (free = 1000, now?: () => number) => memoryCreditStore(free, { testMode: false, now });
const terms = (usd: number, maxCapped = Infinity) => ({ usd, maxCapped });

describe('whose money AI work spends', () => {
  it('uses free credits on the allowance first, then bought ones on the buyer', async () => {
    const store = live();
    await store.syncPayment(pack(), 'webhook');
    expect(await store.funds('u')).toEqual({ balance: 11_000, paid: 10_000, unverified: 0, blocked: false });
    const taken = await store.debit('u', 1500, 'run', terms(7.5));
    expect(taken).toMatchObject({ ok: true, balance: 9500, held: { capped: 1000, paid: 500, cappedUsd: 5, paidUsd: 2.5 } });
    // 1,100 used: all free ones and 100 bought.
    expect(await store.settleDebit('u', 'run', 1100, { costUsd: 5.5 })).toBe(400);
    expect(store.wallet('u')).toMatchObject({ credits: 9900, paid: 9900, spent: 1100, holds: {} });
    expect(store.wallet('u').fundsUsd).toBeCloseTo(99.99 - 0.5);
  });

  it('keeps free credits waiting when the allowance is used up, and lets bought ones work', async () => {
    const store = live();
    expect(await store.debit('u', 10, 'a', terms(0.05, 0))).toMatchObject({ ok: false, reason: 'allowance', balance: 1000 });
    await store.syncPayment(pack(), 'confirm');
    expect(await store.debit('u', 10, 'b', terms(0.05, 0))).toMatchObject({ ok: true, held: { capped: 0, paid: 10 } });
    expect(await store.debit('u', 10_991, 'c', terms(0.05))).toMatchObject({ ok: false, reason: 'credits' });
    expect(await store.debit('u', 10_500, 'd', terms(0.05, 0))).toMatchObject({ ok: false, reason: 'allowance' });
  });

  it('never lets anyone cost more than they paid', async () => {
    const store = live(0);
    await store.syncPayment(pack({ amountCents: 999, credits: 1000 }), 'confirm');
    // Failed work is free for the person but was billed to the site.
    for (let i = 0; i < 4; i++) {
      await store.debit('u', 100, `f${i}`, terms(2));
      expect(await store.refund('u', `f${i}`, 2)).toBe(true);
    }
    expect(store.wallet('u')).toMatchObject({ credits: 1000, paid: 1000 });
    expect(await store.debit('u', 100, 'last', terms(2))).toMatchObject({ ok: false, reason: 'funds' });
    expect(await store.debit('u', 100, 'small', terms(1.9))).toMatchObject({ ok: true });
  });

  it('counts a failed request’s cost against whoever funded it, and refunds once', async () => {
    const store = live();
    await store.syncPayment(pack(), 'confirm');
    await store.debit('u', 20, 'x', terms(0.1, 0));
    expect(await store.refund('u', 'x', 0.04)).toBe(true);
    expect(await store.refund('u', 'x', 0.04)).toBe(false);
    expect(await store.settleDebit('u', 'x', 0)).toBe(0);
    expect(await store.balance('u')).toBe(11_000);
    expect(store.wallet('u').fundsUsd).toBeCloseTo(99.95);
  });

  it('takes no more than there is from many requests at once', async () => {
    const store = live(100);
    const taken = await Promise.all(Array.from({ length: 20 }, (_, i) => store.debit('u', 30, `r${i}`, terms(0.15))));
    expect(taken.filter((t) => t.ok)).toHaveLength(3);
    expect(await store.balance('u')).toBe(10);
  });

  it('gives back credits when the request behind them died, but not those of a long run', async () => {
    let now = 1_000_000;
    const store = live(1000, () => now);
    await store.syncPayment(pack(), 'confirm');
    await store.debit('u', 100, 'request', terms(0.5, 0));
    await store.debit('u', 2500, 'run', { ...terms(12.5, 0), keep: true });
    now += HOLD_TTL_MS + 1;
    expect(await store.balance('u')).toBe(11_000 - 2500);
    // What it may have cost still counts, and a late answer gives nothing back twice.
    expect(await store.settleDebit('u', 'request', 0)).toBe(0);
    expect(store.wallet('u').fundsUsd).toBeCloseTo(99.99 - 12.5 - 0.5);
    expect(await store.settleDebit('u', 'run', 2000, { paid: { credits: 2000, usd: 10 } })).toBe(500);
    expect(await store.balance('u')).toBe(9000);
  });

  it('splits a run’s use between allowance and purchases as the run counted it', () => {
    const w = readWallet({ credits: 5000, paid: 4000, purchased: 5000, purchasedSeen: 5000, fundsUsd: 40 }, 1000, 0);
    const opened = openHold(w, 'run', { credits: 2500, usd: 12.5, maxCapped: Infinity, testMode: false, keep: true }, 0);
    if (!opened.ok) throw new Error(opened.reason);
    expect(opened.hold).toMatchObject({ free: 1000, paid: 1500, paidUsd: 7.5 });
    // The allowance ran out early, so most of the free credits were never used.
    const { wallet, returned } = closeHold(opened.wallet, 'run', { credits: 1100, paid: { credits: 1000, usd: 5 } });
    expect(returned).toBe(1400);
    expect(wallet).toMatchObject({ credits: 3900, paid: 3000 });
    expect(wallet.fundsUsd).toBeCloseTo(35);
  });
});

describe('payments in test mode', () => {
  const test = pack({ paymentIntentId: 'pi_test1', live: false });

  it('never count in production', async () => {
    const store = live();
    await store.syncPayment(test, 'webhook');
    expect(await store.funds('u')).toMatchObject({ balance: 1000, paid: 0 });
    expect(await store.debit('u', 1001, 'x', terms(5))).toMatchObject({ ok: false, reason: 'credits' });
  });

  it('work on a preview, within the free allowance only', async () => {
    const store = memoryCreditStore(1000);
    await store.syncPayment(test, 'confirm');
    expect(await store.funds('u')).toMatchObject({ balance: 11_000, paid: 0 });
    expect(await store.debit('u', 100, 'x', terms(0.5, 0))).toMatchObject({ ok: false, reason: 'allowance' });
    await store.debit('u', 100, 'y', terms(0.5));
    expect(store.wallet('u')).toMatchObject({ credits: 1000, test: 9900, fundsUsd: 0 });
    expect(await store.settleDebit('u', 'y', 40, { costUsd: 0.2 })).toBe(60);
    expect(store.wallet('u')).toMatchObject({ credits: 1000, test: 9960 });
  });

  it('are taken back when refunded, without touching real credits', async () => {
    const store = memoryCreditStore(1000);
    await store.syncPayment(test, 'confirm');
    await store.syncPayment({ ...test, refundedCents: 9999 }, 'webhook');
    expect(store.wallet('u')).toMatchObject({ credits: 1000, test: 0, owed: 0 });
  });
});

describe('refunds and disputes', () => {
  it('take back the refunded share once, whatever the number of events', async () => {
    const store = live(0);
    await store.syncPayment(pack(), 'confirm');
    const half = pack({ refundedCents: 5000 });
    expect(await store.syncPayment(half, 'webhook')).toMatchObject({ status: 'adjusted', reversed: true });
    expect(await store.syncPayment(half, 'webhook')).toMatchObject({ status: 'duplicate', reversed: false });
    expect(await store.balance('u')).toBe(4999);
    expect(store.wallet('u').fundsUsd).toBeCloseTo(49.99, 1);
    await store.syncPayment(pack({ refundedCents: 9999 }), 'webhook');
    expect(store.wallet('u')).toMatchObject({ credits: 0, paid: 0, owed: 0 });
  });

  it('leave free credits alone and take what running work gives back', async () => {
    const store = live();
    await store.syncPayment(pack(), 'confirm');
    await store.debit('u', 10_000, 'run', { ...terms(50, 0), keep: true });
    await store.syncPayment(pack({ refundedCents: 9999 }), 'webhook');
    expect(store.wallet('u')).toMatchObject({ credits: 1000, paid: 0, owed: 10_000 });
    expect(await store.settleDebit('u', 'run', 2000, { paid: { credits: 2000, usd: 10 } })).toBe(0);
    expect(store.wallet('u')).toMatchObject({ credits: 1000, paid: 0, owed: 2000 });
    expect(await store.debit('u', 100, 'more', terms(0.5, 0))).toMatchObject({ ok: false, reason: 'allowance' });
  });

  it('do not eat a later purchase', async () => {
    const store = live(0);
    await store.syncPayment(pack(), 'confirm');
    await store.debit('u', 4000, 'a', terms(20));
    await store.settleDebit('u', 'a', 4000, { costUsd: 20 });
    await store.syncPayment(pack({ refundedCents: 9999 }), 'webhook');
    expect(store.wallet('u')).toMatchObject({ credits: 0, owed: 4000 });
    await store.syncPayment(pack({ paymentIntentId: 'pi_live2' }), 'confirm');
    expect(store.wallet('u')).toMatchObject({ credits: 10_000, paid: 10_000, owed: 0 });
    expect(store.wallet('u').fundsUsd).toBeCloseTo(99.99);
  });

  it('block credits while a payment is contested and restore them when the site wins', async () => {
    const store = live(0);
    await store.syncPayment(pack(), 'confirm');
    await store.debit('u', 1000, 'a', terms(5));
    await store.settleDebit('u', 'a', 1000, { costUsd: 5 });
    await store.syncPayment(pack({ disputed: true }), 'webhook');
    expect(await store.funds('u')).toMatchObject({ balance: 0, paid: 0, blocked: true });
    await store.syncPayment(pack(), 'webhook');
    expect(await store.funds('u')).toMatchObject({ balance: 9000, paid: 9000, blocked: false });
    expect(store.wallet('u').fundsUsd).toBeCloseTo(94.99);
  });

  it('ignore an older answer that arrives late', async () => {
    const store = live(0);
    await store.syncPayment(pack({ asOf: 1 }), 'confirm');
    await store.syncPayment(pack({ asOf: 3, refundedCents: 9999 }), 'webhook');
    await store.syncPayment(pack({ asOf: 2 }), 'webhook');
    expect(await store.balance('u')).toBe(0);
  });
});

describe('balances from before purchases were told apart', () => {
  const old = { credits: 9400, purchased: 10_000, spent: 1600, freeCredits: 1000 };
  const record = { paymentIntentId: 'pi_live1', userId: 'u', amountCents: 9999, currency: 'usd', credits: 10_000, source: 'confirm' as const };

  it('keep every credit, within the allowance until Stripe confirms the payment', async () => {
    const store = live();
    store.wallets.set('u', old);
    store.globalPayments.set('pi_live1', record);
    expect(await store.funds('u')).toMatchObject({ balance: 9400, paid: 0, unverified: 9400 });
    expect(await store.debit('u', 100, 'x', terms(0.5, 0))).toMatchObject({ ok: false, reason: 'allowance' });
    expect(await store.syncPayment(pack(), 'confirm')).toMatchObject({ status: 'duplicate', balance: 9400 });
    expect(await store.funds('u')).toMatchObject({ balance: 9400, paid: 9400, unverified: 0 });
    expect(store.wallet('u').fundsUsd).toBeCloseTo(99.99 * 0.94);
    await store.syncPayment(pack({ refundedCents: 9999 }), 'webhook');
    expect(store.wallet('u')).toMatchObject({ credits: 0, owed: 0 });
  });

  it('move to the test side when the payment was a test', async () => {
    const store = live();
    store.wallets.set('u', old);
    store.globalPayments.set('pi_live1', record);
    await store.syncPayment(pack({ live: false }), 'confirm');
    expect(store.wallet('u')).toMatchObject({ credits: 0, test: 9400, paid: 0 });
  });

  it('follow what an older version of the app adds and takes on the same database', () => {
    const saved = walletFields(readWallet({ credits: 11_000, paid: 10_000, purchased: 10_000, purchasedSeen: 10_000, fundsUsd: 99.99 }, 1000, 0));
    // It spends 1,500 and records a 2,000 credit purchase without sorting either.
    expect(readWallet({ ...saved, credits: 11_500, purchased: 12_000 }, 1000, 0)).toMatchObject({ credits: 11_500, paid: 10_000, unverified: 1500 });
    expect(readWallet({ ...saved, credits: 9000 }, 1000, 0)).toMatchObject({ credits: 9000, paid: 9000, unverified: 0 });
  });

  it('close a debit the older version made', async () => {
    const store = live();
    store.wallets.set('u', { credits: 500, purchased: 0, spent: 500 });
    store.ledger.set('u:run-old', { amount: 500, refunded: false });
    expect(await store.settleDebit('u', 'run-old', 120)).toBe(380);
    expect(await store.balance('u')).toBe(880);
    expect(await store.settleDebit('u', 'run-old', 0)).toBe(0);
  });
});
