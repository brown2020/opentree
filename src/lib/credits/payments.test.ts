import { describe, expect, it } from 'vitest';
import { calculateCredits, CREDIT_PACKS, getCreditSettings, isAllowedAmount } from './config';
import { memoryCreditStore } from './memoryStore';
import { PaymentValidationError, resolvePaymentIntentId, verifyPaymentIntent, type PaymentIntentLike } from './payments';

const intent = (over: Partial<PaymentIntentLike> = {}): PaymentIntentLike => ({
  id: 'pi_test1234567',
  status: 'succeeded',
  amount: 999,
  amount_received: 999,
  currency: 'usd',
  metadata: { app: 'opentree', userId: 'u1' },
  ...over,
});

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof PaymentValidationError ? e.code : 'other';
  }
  return 'none';
};

describe('credit config (BotMuseum tiers)', () => {
  it('maps pack prices to credits and falls back to 1 cent = 0.1 credit', () => {
    expect(CREDIT_PACKS.map((p) => [p.amountCents, p.credits])).toEqual([[999, 1000], [1999, 2000], [4999, 5000], [9999, 10000]]);
    expect(calculateCredits(1999)).toBe(2000);
    expect(calculateCredits(500)).toBe(50);
    expect(isAllowedAmount(999)).toBe(true);
    expect(isAllowedAmount(1000)).toBe(false);
  });

  it('reads free credits and per-request costs from env with safe fallbacks', () => {
    expect(getCreditSettings({})).toEqual({ freeCredits: 1000, costs: { ask: 10, research: 15, story: 20 } });
    expect(getCreditSettings({ AI_FREE_CREDITS: '200', AI_CREDITS_ASK: '3', AI_CREDITS_STORY: 'x' })).toEqual({ freeCredits: 200, costs: { ask: 3, research: 15, story: 20 } });
  });
});

describe('verifyPaymentIntent', () => {
  it('accepts a succeeded OpenTree intent and derives credits from the amount', () => {
    expect(verifyPaymentIntent(intent(), 'u1')).toEqual({ paymentIntentId: 'pi_test1234567', userId: 'u1', amountCents: 999, currency: 'usd', credits: 1000 });
  });

  it('rejects anything not paid, not ours, not this user, or not a pack', () => {
    expect(code(() => resolvePaymentIntentId('cs_test_123'))).toBe('bad_identifier');
    expect(code(() => resolvePaymentIntentId(42))).toBe('bad_identifier');
    expect(code(() => verifyPaymentIntent(intent({ metadata: { userId: 'u1' } }), 'u1'))).toBe('not_opentree');
    expect(code(() => verifyPaymentIntent(intent({ metadata: { app: 'opentree' } }), 'u1'))).toBe('missing_user');
    expect(code(() => verifyPaymentIntent(intent(), 'someone-else'))).toBe('user_mismatch');
    expect(code(() => verifyPaymentIntent(intent({ status: 'processing' }), 'u1'))).toBe('not_succeeded');
    expect(code(() => verifyPaymentIntent(intent({ currency: 'eur' }), 'u1'))).toBe('bad_amount');
    expect(code(() => verifyPaymentIntent(intent({ amount: 1, amount_received: 1 }), 'u1'))).toBe('bad_amount');
    expect(code(() => verifyPaymentIntent(intent({ amount_received: 500 }), 'u1'))).toBe('bad_amount');
  });
});

describe('settling a debit', () => {
  it('gives back what was not used, once, and never more than was taken', async () => {
    const store = memoryCreditStore(1000);
    await store.debit('u1', 500, 'run-1');
    expect(await store.settleDebit('u1', 'run-1', 120)).toBe(380);
    expect(await store.settleDebit('u1', 'run-1', 0)).toBe(0);
    expect(await store.balance('u1')).toBe(880);
    await store.debit('u1', 100, 'run-2');
    expect(await store.settleDebit('u1', 'run-2', 900)).toBe(0);
    expect(await store.settleDebit('u1', 'never-taken', 0)).toBe(0);
    expect(await store.balance('u1')).toBe(780);
  });
});
