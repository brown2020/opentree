import { describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';
import { confirmPayment, createPaymentIntent, getCreditsSummary, handleStripeWebhook, refreshPayments, type CreditsDeps, type StripeLike } from './handlers';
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
    expect(first).toMatchObject({ status: 200, body: { creditsAdded: 2000, balance: 3000, alreadyConfirmed: false } });
    const again = await Promise.all([1, 2, 3].map(() => confirmPayment(auth(), { paymentIntentId: 'pi_paid12345' }, d)));
    for (const r of again) expect(r).toMatchObject({ status: 200, body: { alreadyConfirmed: true, balance: 3000 } });
    expect(store.balances.get('u1')).toBe(3000);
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

describe('refunds, disputes, and test payments', () => {
  const event = (type: string, object: unknown) => JSON.stringify({ id: 'evt_1', object: 'event', type, data: { object } });
  const send = (payload: string, d: CreditsDeps) => handleStripeWebhook(payload, realStripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET }), d);
  const live = (id: string, over: Partial<PaymentIntentLike> = {}): PaymentIntentLike => ({ ...paid(id, 'u1', 9999), livemode: true, ...over });

  /** The production site: a live key, and test credits that count for nothing. */
  function production(intents: Record<string, PaymentIntentLike>, disputes: { status: string }[] = []) {
    const { stripe, created } = fakeStripe(intents);
    stripe.disputes = { list: async () => ({ data: disputes }) };
    const store = memoryCreditStore(1000, { testMode: false });
    const onReversed = vi.fn(async () => undefined);
    return { ...deps({ stripe, store, onReversed, testMode: false }), store, onReversed, intents, created };
  }

  it('takes credits back when Stripe says the payment was refunded, and stops work it paid for', async () => {
    const { d, store, intents, onReversed } = production({ pi_live123456: live('pi_live123456') });
    await confirmPayment(auth(), { paymentIntentId: 'pi_live123456' }, d);
    expect(store.balances.get('u1')).toBe(11_000);
    intents.pi_live123456 = live('pi_live123456', { latest_charge: { amount_refunded: 9999 } });
    const refunded = event('charge.refunded', { id: 'ch_1', payment_intent: 'pi_live123456', amount_refunded: 1 });
    expect(await send(refunded, d)).toMatchObject({ status: 200, body: { action: 'adjusted' } });
    expect(await send(refunded, d)).toMatchObject({ body: { action: 'duplicate' } });
    expect(store.balances.get('u1')).toBe(1000);
    expect(onReversed).toHaveBeenCalledTimes(1);
  });

  it('holds credits and new purchases during a dispute, and restores them when it is won', async () => {
    const disputes = [{ status: 'needs_response' }];
    const { d, store, intents } = production({ pi_live123456: live('pi_live123456') }, disputes);
    await confirmPayment(auth(), { paymentIntentId: 'pi_live123456' }, d);
    await store.debit('u1', 5000, 'x', { usd: 25, maxCapped: 0 });
    await store.settleDebit('u1', 'x', 5000, { costUsd: 25 });
    intents.pi_live123456 = live('pi_live123456', { latest_charge: { disputed: true } });
    await send(event('charge.dispute.created', { id: 'dp_1', payment_intent: 'pi_live123456' }), d);
    expect(store.balances.get('u1')).toBe(1000);
    expect(await createPaymentIntent(auth(), { amountCents: 9999 }, d)).toMatchObject({ status: 409, body: { code: 'payment_contested' } });
    disputes[0].status = 'won';
    await send(event('charge.dispute.closed', { id: 'dp_1', payment_intent: 'pi_live123456' }), d);
    expect(store.balances.get('u1')).toBe(6000);
    expect((await createPaymentIntent(auth(), { amountCents: 9999 }, d)).status).toBe(200);
  });

  it('ignores charges of other apps and asks Stripe to retry when it cannot be reached', async () => {
    const { d } = production({ pi_other12345: { ...live('pi_other12345'), metadata: {} } });
    expect(await send(event('charge.refunded', { payment_intent: 'pi_other12345' }), d)).toMatchObject({ body: { action: 'ignored_other_app' } });
    expect(await send(event('charge.refunded', { payment_intent: null }), d)).toMatchObject({ body: { action: 'ignored' } });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    d.stripe!.paymentIntents.retrieve = async () => { throw new Error('network'); };
    expect((await send(event('payment_intent.succeeded', live('pi_live123456')), d)).status).toBe(500);
  });

  it('never turns a test payment into credits in production, or shows it there', async () => {
    const { d, store } = production({ pi_test123456: live('pi_test123456', { livemode: false }), pi_none123456: live('pi_none123456', { livemode: undefined }) });
    for (const id of ['pi_test123456', 'pi_none123456']) await confirmPayment(auth(), { paymentIntentId: id }, d);
    expect(store.balances.get('u1')).toBe(1000);
    expect(await getCreditsSummary(auth(), d)).toMatchObject({ body: { balance: 1000, paid: 0, payments: [] } });
  });

  it('sorts older purchases by asking Stripe, and leaves what it cannot prove as it is', async () => {
    const { d, store } = production({ pi_live123456: live('pi_live123456') });
    const record = (id: string) => ({ paymentIntentId: id, userId: 'u1', amountCents: 9999, currency: 'usd', credits: 10_000, source: 'confirm' as const });
    store.wallets.set('u1', { credits: 21_000, purchased: 20_000, spent: 0 });
    store.globalPayments.set('pi_live123456', record('pi_live123456'));
    store.globalPayments.set('pi_gone123456', record('pi_gone123456'));
    await refreshPayments('u1', d, { now: 1 });
    expect(await store.funds('u1')).toMatchObject({ balance: 21_000, paid: 10_000, unverified: 10_000 });
    d.stripe!.paymentIntents.retrieve = async () => { throw Object.assign(new Error("No such payment_intent: 'pi_gone123456'; a similar object exists in test mode, but a live mode key was used to make this request."), { code: 'resource_missing' }); };
    await refreshPayments('u1', d, { now: 2 });
    expect(await store.funds('u1')).toMatchObject({ unverified: 10_000 });
    await refreshPayments('u1', d, { now: 1_000_000 });
    expect(await store.funds('u1')).toMatchObject({ balance: 11_000, paid: 10_000, unverified: 0 });
  });

  it('notices a refund without a webhook before a long run', async () => {
    const { d, store, intents, onReversed } = production({ pi_live123456: live('pi_live123456') });
    await confirmPayment(auth(), { paymentIntentId: 'pi_live123456' }, d);
    intents.pi_live123456 = live('pi_live123456', { latest_charge: { amount_refunded: 9999 } });
    await refreshPayments('u1', d, { all: true, now: Date.now() + 5000 });
    expect(await store.funds('u1')).toMatchObject({ balance: 1000, paid: 0 });
    expect(onReversed).toHaveBeenCalledWith('u1');
  });

  it('says what can be used when the free allowance is used up', async () => {
    const { d } = production({ pi_live123456: live('pi_live123456') });
    d.allowance = { leftUsd: async () => 0, creditsPerUsd: 200 };
    expect(await getCreditsSummary(auth(), d)).toMatchObject({ body: { balance: 1000, usable: 0 } });
    await confirmPayment(auth(), { paymentIntentId: 'pi_live123456' }, d);
    expect(await getCreditsSummary(auth(), d)).toMatchObject({ body: { balance: 11_000, paid: 10_000, usable: 10_000 } });
  });
});
