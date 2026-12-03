import { describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';
import { confirmPayment, createPaymentIntent, getCreditsSummary, handleStripeWebhook, type CreditsDeps, type StripeLike } from './handlers';
import { memoryCreditStore } from './memoryStore';
import type { PaymentIntentLike } from './payments';

const WEBHOOK_SECRET = 'whsec_test_secret';
const realStripe = new Stripe('sk_test_not_a_real_key');

function fakeStripe(intents: Record<string, PaymentIntentLike>) {
  const created: unknown[] = [];
  const stripe: StripeLike = {
    paymentIntents: {
      create: vi.fn(async (params, options) => {
        created.push({ params, options });
        return { id: 'pi_new123456', client_secret: 'pi_new123456_secret_x' };
      }),
      retrieve: vi.fn(async (id: string) => {
        if (!intents[id]) throw Object.assign(new Error('No such payment_intent'), { code: 'resource_missing' });
        return intents[id];
      }),
    },
    webhooks: { constructEvent: (payload, header, secret) => realStripe.webhooks.constructEvent(payload, header, secret) as never },
  };
  return { stripe, created };
}

const paid = (id: string, userId: string, amount = 1999): PaymentIntentLike => ({
  id,
  status: 'succeeded',
  amount,
  amount_received: amount,
  currency: 'usd',
  metadata: { app: 'opentree', userId },
});

function deps(over: Partial<CreditsDeps> = {}) {
  const store = memoryCreditStore();
  const { stripe, created } = fakeStripe({ pi_paid12345: paid('pi_paid12345', 'u1'), pi_pending1234: { ...paid('pi_pending1234', 'u1'), status: 'processing' } });
  const d: CreditsDeps = {
    verifyToken: async (t) => {
      if (t === 'bad') throw new Error('bad');
      return { uid: t === 'u2' ? 'u2' : 'u1', emailVerified: t !== 'unverified' };
    },
    store,
    stripe,
    publishableKey: 'pk_test_x',
    webhookSecret: WEBHOOK_SECRET,
    productName: 'OpenTree AI credits',
    costs: { ask: 10, research: 15, story: 20 },
    ...over,
  };
  return { d, store, created };
}

const auth = (t = 'u1') => `Bearer ${t}`;

describe('credits summary and payments-not-configured state', () => {
  it('starts every account with the free credits', async () => {
    const { d } = deps();
    const res = await getCreditsSummary(auth(), d);
    expect(res).toMatchObject({ status: 200, body: { balance: 1000, paymentsEnabled: true, publishableKey: 'pk_test_x', costs: { ask: 10 } } });
  });

  it('works without Stripe keys but refuses purchases clearly', async () => {
    const { d } = deps({ stripe: null, publishableKey: null, webhookSecret: null });
    expect(await getCreditsSummary(auth(), d)).toMatchObject({ status: 200, body: { balance: 1000, paymentsEnabled: false, publishableKey: null } });
    expect(await createPaymentIntent(auth(), { amountCents: 999 }, d)).toMatchObject({ status: 503, body: { code: 'payments_not_configured' } });
    expect(await confirmPayment(auth(), { paymentIntentId: 'pi_paid12345' }, d)).toMatchObject({ status: 503 });
    expect(await handleStripeWebhook('{}', 'sig', d)).toMatchObject({ status: 503 });
  });

  it('requires a valid, verified token', async () => {
    const { d } = deps();
    expect((await getCreditsSummary(null, d)).status).toBe(401);
    expect((await getCreditsSummary(auth('bad'), d)).status).toBe(401);
    expect((await createPaymentIntent(auth('unverified'), { amountCents: 999 }, d)).status).toBe(403);
  });
});

describe('createPaymentIntent', () => {
  it('creates an intent for an allowed pack, tagged with the verified user', async () => {
    const { d, created } = deps();
    const res = await createPaymentIntent(auth(), { amountCents: 9999, attemptId: 'abc12345-xyz' }, d);
    expect(res).toMatchObject({ status: 200, body: { clientSecret: 'pi_new123456_secret_x', amountCents: 9999, credits: 10000 } });
    expect(created[0]).toMatchObject({
      params: { amount: 9999, currency: 'usd', metadata: { app: 'opentree', userId: 'u1', credits: '10000' } },
      options: { idempotencyKey: 'opentree-pi-u1-abc12345-xyz-9999' },
    });
  });

  it('rejects amounts that are not packs', async () => {
    const { d } = deps();
    expect((await createPaymentIntent(auth(), { amountCents: 1 }, d)).status).toBe(400);
    expect((await createPaymentIntent(auth(), { amountCents: '999' }, d)).status).toBe(400);
  });
});

describe('confirmPayment (BotMuseum confirm-payment flow)', () => {
  it('grants credits once, however many times it is confirmed', async () => {
    const { d, store } = deps();
    const first = await confirmPayment(auth(), { paymentIntentId: 'pi_paid12345' }, d);
    expect(first).toMatchObject({ status: 200, body: { creditsAdded: 1500, balance: 2500, alreadyConfirmed: false } });
    const again = await Promise.all([1, 2, 3].map(() => confirmPayment(auth(), { paymentIntentId: 'pi_paid12345' }, d)));
    for (const r of again) expect(r).toMatchObject({ status: 200, body: { alreadyConfirmed: true, balance: 2500 } });
    expect(store.balances.get('u1')).toBe(2500);
  });

  it('refuses another user’s payment, unpaid intents, and unknown IDs', async () => {
    const { d } = deps();
    expect(await confirmPayment(auth('u2'), { paymentIntentId: 'pi_paid12345' }, d)).toMatchObject({ status: 403, body: { code: 'user_mismatch' } });
    expect(await confirmPayment(auth(), { paymentIntentId: 'pi_pending1234' }, d)).toMatchObject({ status: 409, body: { code: 'not_succeeded' } });
    expect(await confirmPayment(auth(), { paymentIntentId: 'pi_missing123' }, d)).toMatchObject({ status: 404 });
    expect(await confirmPayment(auth(), { paymentIntentId: 'not-an-id' }, d)).toMatchObject({ status: 400 });
  });
});

describe('handleStripeWebhook', () => {
  const event = (object: unknown, type = 'payment_intent.succeeded') => JSON.stringify({ id: 'evt_1', object: 'event', type, data: { object } });
  const sign = (payload: string, secret = WEBHOOK_SECRET) => realStripe.webhooks.generateTestHeaderString({ payload, secret });

  it('grants credits from a signed payment_intent.succeeded event, idempotently with confirm', async () => {
    const { d, store } = deps();
    const payload = event(paid('pi_hook123456', 'u1', 999));
    expect(await handleStripeWebhook(payload, sign(payload), d)).toMatchObject({ status: 200, body: { action: 'granted' } });
    expect(await handleStripeWebhook(payload, sign(payload), d)).toMatchObject({ status: 200, body: { action: 'duplicate' } });
    expect(store.balances.get('u1')).toBe(2000);
  });

  it('rejects bad signatures and ignores other events and other apps', async () => {
    const { d, store } = deps();
    const payload = event(paid('pi_hook123456', 'u1', 999));
    expect(await handleStripeWebhook(payload, sign(payload, 'whsec_wrong'), d)).toMatchObject({ status: 400, body: { code: 'bad_signature' } });
    expect(await handleStripeWebhook(payload, null, d)).toMatchObject({ status: 400 });
    const other = event({ id: 'pi_x', metadata: {} }, 'charge.succeeded');
    expect(await handleStripeWebhook(other, sign(other), d)).toMatchObject({ status: 200, body: { action: 'ignored' } });
    const otherApp = event({ ...paid('pi_bm12345678', 'u1'), metadata: { userId: 'u1' } });
    expect(await handleStripeWebhook(otherApp, sign(otherApp), d)).toMatchObject({ status: 200, body: { action: 'ignored_other_app' } });
    const tampered = event({ ...paid('pi_bad1234567', 'u1'), amount: 5, amount_received: 5 });
    expect(await handleStripeWebhook(tampered, sign(tampered), d)).toMatchObject({ status: 200, body: { action: 'rejected_bad_amount' } });
    expect(store.balances.get('u1')).toBeUndefined();
  });
});
