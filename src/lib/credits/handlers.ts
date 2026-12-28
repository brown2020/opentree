import { z } from 'zod';
import { ALLOWED_PAYMENT_AMOUNTS, CREDIT_PACKS, calculateCredits, type CreditedMode } from './config';
import {
  PAYMENT_APP_TAG,
  PaymentValidationError,
  resolvePaymentIntentId,
  verifyPaymentIntent,
  type CreditStore,
  type PaymentIntentLike,
  type PaymentRecord,
  type PaymentState,
} from './payments';
import { usableCredits } from './hold';

/** The parts of the Stripe SDK the handlers use, so tests can pass a fake. */
export interface StripeLike {
  paymentIntents: {
    create(
      params: { amount: number; currency: string; metadata: Record<string, string>; description: string; automatic_payment_methods: { enabled: boolean } },
      options?: { idempotencyKey?: string }
    ): Promise<{ id: string; client_secret: string | null }>;
    retrieve(id: string, params?: { expand?: string[] }): Promise<PaymentIntentLike>;
  };
  disputes?: { list(params: { payment_intent: string; limit?: number }): Promise<{ data: { status: string }[] }> };
  webhooks: {
    constructEvent(payload: string, header: string, secret: string): { id: string; type: string; data: { object: unknown } };
  };
}

export interface CreditsDeps {
  verifyToken(token: string): Promise<{ uid: string; emailVerified: boolean }>;
  store: CreditStore;
  /** Null when STRIPE_SECRET_KEY is not set: balances still work, purchases do not. */
  stripe: StripeLike | null;
  publishableKey: string | null;
  webhookSecret: string | null;
  productName: string;
  costs: Record<CreditedMode, number>;
  /** Stripe test payments count here. Never true in production. */
  testMode?: boolean;
  /** What is left of the site's monthly allowance for free use, in dollars, and what a dollar takes in credits. */
  allowance?: { leftUsd(): Promise<number>; creditsPerUsd: number };
  /** A payment was refunded or contested: work it was paying for should stop. */
  onReversed?(uid: string): Promise<void>;
}

type Result<T> = { status: 200; body: T } | { status: number; body: { code: string; message: string } };

const fail = (status: number, code: string, message: string) => ({ status, body: { code, message } });

export const PAYMENTS_NOT_CONFIGURED = 'Payments are not configured on this server yet. Your free credits still work.';

async function authenticate(authorization: string | null, deps: CreditsDeps): Promise<{ uid: string } | { error: { status: number; body: { code: string; message: string } } }> {
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return { error: fail(401, 'unauthenticated', 'Sign in to manage credits.') };
  try {
    const user = await deps.verifyToken(token);
    if (!user.emailVerified) return { error: fail(403, 'email_unverified', 'Verify your email address first.') };
    return { uid: user.uid };
  } catch {
    return { error: fail(401, 'invalid_token', 'Your session has expired. Refresh the page and try again.') };
  }
}

export interface CreditsSummary {
  balance: number;
  costs: Record<CreditedMode, number>;
  packs: typeof CREDIT_PACKS;
  paymentsEnabled: boolean;
  publishableKey: string | null;
  payments: PaymentRecord[];
  /** Bought credits. They work even when the free monthly allowance is used up. */
  paid: number;
  /** What can be used right now. Less than the balance when the allowance is running out. */
  usable: number;
  testMode: boolean;
}

/** How a payment stands with Stripe now. Always asked for with the secret key, never taken from the browser. */
export async function fetchPayment(stripe: StripeLike, id: string, expectedUserId?: string, asOf = Date.now()): Promise<PaymentState> {
  return paymentState(stripe, await stripe.paymentIntents.retrieve(id, { expand: ['latest_charge'] }), expectedUserId, asOf);
}

async function paymentState(stripe: StripeLike, intent: PaymentIntentLike, expectedUserId?: string, asOf = Date.now()): Promise<PaymentState> {
  const payment = verifyPaymentIntent(intent, expectedUserId);
  const charge = typeof intent.latest_charge === 'object' ? intent.latest_charge : null;
  // The charge stays marked as disputed after the site wins, so the disputes themselves decide.
  const disputes = charge?.disputed && stripe.disputes ? (await stripe.disputes.list({ payment_intent: intent.id, limit: 10 })).data : [];
  return { ...payment, live: intent.livemode === true, refundedCents: charge?.amount_refunded ?? 0, disputed: disputes.some((d) => ['needs_response', 'under_review', 'lost'].includes(d.status)), asOf };
}

const isMissing = (error: unknown) => (error as { code?: string })?.code === 'resource_missing';

const RECHECK_MS = 10 * 60 * 1000;
const checked = new Map<string, number>();

/**
 * Ask Stripe about payments recorded before their mode was, and with `all`
 * also whether any other was refunded or contested. Stripe being down changes
 * nothing: unsorted credits stay usable within the free allowance.
 */
export async function refreshPayments(uid: string, deps: Pick<CreditsDeps, 'store' | 'stripe' | 'onReversed'>, { all = false, now = Date.now() } = {}): Promise<void> {
  const { store, stripe } = deps;
  const key = `${uid}:${all}`;
  if (!stripe || now - (checked.get(key) ?? -Infinity) < RECHECK_MS) return;
  const { unverified } = await store.funds(uid);
  if (!all && unverified === 0) return;
  if (checked.size > 5000) checked.clear();
  checked.set(key, now);
  const states = await Promise.all((await store.recentPayments(uid, 50)).filter((p) => !p.mode || (all && p.mode === 'live')).map(async (p): Promise<PaymentState | null> => {
    try {
      return await fetchPayment(stripe, p.paymentIntentId, uid, now);
    } catch (error) {
      // Stripe says so when a live key asks for a test payment. Anything else proves nothing.
      if (!p.mode && isMissing(error) && /exists in test mode/i.test(String((error as Error).message))) {
        return { paymentIntentId: p.paymentIntentId, userId: uid, amountCents: p.amountCents, currency: 'usd', credits: p.credits, live: false, refundedCents: 0, disputed: false, asOf: now };
      }
      return null;
    }
  }));
  // Real money first: what is left of an older balance belongs to it before any test payment.
  for (const state of states.filter((s) => s !== null).sort((a, b) => Number(b.live) - Number(a.live))) {
    const result = await store.syncPayment(state, 'confirm');
    if (result.status !== 'other_user' && result.reversed) await deps.onReversed?.(uid);
  }
}

/** GET /api/credits: balance, costs, packs, whether purchases work, and recent purchases. */
export async function getCreditsSummary(authorization: string | null, deps: CreditsDeps): Promise<Result<CreditsSummary>> {
  const auth = await authenticate(authorization, deps);
  if ('error' in auth) return auth.error;
  await refreshPayments(auth.uid, deps).catch((e) => console.error('Checking earlier payments failed', e instanceof Error ? e.message : e));
  const [funds, payments, leftUsd] = await Promise.all([deps.store.funds(auth.uid), deps.store.recentPayments(auth.uid, 20), deps.allowance?.leftUsd()]);
  const paymentsEnabled = !!(deps.stripe && deps.publishableKey);
  const testMode = !!deps.testMode;
  return {
    status: 200,
    body: {
      balance: funds.balance, paid: funds.paid, usable: deps.allowance && leftUsd !== undefined ? usableCredits(funds, leftUsd, deps.allowance.creditsPerUsd) : funds.balance,
      costs: deps.costs, packs: CREDIT_PACKS, paymentsEnabled, publishableKey: paymentsEnabled ? deps.publishableKey : null, testMode,
      payments: payments.filter((p) => testMode || p.mode !== 'test'),
    },
  };
}

const createSchema = z.object({
  amountCents: z.number().int().refine((n) => ALLOWED_PAYMENT_AMOUNTS.includes(n), 'Unsupported payment amount'),
  /** Client-generated per checkout visit, so a double mount or retry reuses one PaymentIntent. */
  attemptId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/).optional(),
});

/** POST /api/credits/payment-intent (BotMuseum createPaymentIntent): a PaymentIntent for an allowed pack, tagged with the verified user. */
export async function createPaymentIntent(authorization: string | null, rawBody: unknown, deps: CreditsDeps): Promise<Result<{ clientSecret: string; amountCents: number; credits: number }>> {
  if (!deps.stripe || !deps.publishableKey) return fail(503, 'payments_not_configured', PAYMENTS_NOT_CONFIGURED);
  const auth = await authenticate(authorization, deps);
  if ('error' in auth) return auth.error;
  const parsed = createSchema.safeParse(rawBody);
  if (!parsed.success) return fail(400, 'bad_request', 'Choose one of the credit packs.');
  const { amountCents, attemptId } = parsed.data;
  const credits = calculateCredits(amountCents);
  if ((await deps.store.funds(auth.uid)).blocked) return fail(409, 'payment_contested', 'An earlier payment is being contested with your bank, so new purchases are paused until that is settled.');
  try {
    const intent = await deps.stripe.paymentIntents.create(
      {
        amount: amountCents,
        currency: 'usd',
        metadata: { app: PAYMENT_APP_TAG, product: deps.productName, userId: auth.uid, credits: String(credits) },
        description: `${deps.productName}: ${credits.toLocaleString('en-US')} credits`,
        automatic_payment_methods: { enabled: true },
      },
      attemptId ? { idempotencyKey: `opentree-pi-${auth.uid}-${attemptId}-${amountCents}` } : undefined
    );
    if (!intent.client_secret) throw new Error('Payment intent created without client secret');
    return { status: 200, body: { clientSecret: intent.client_secret, amountCents, credits } };
  } catch (error) {
    console.error('Stripe payment intent failed', error instanceof Error ? error.message : error);
    return fail(502, 'stripe_error', 'Could not start the payment. Please try again.');
  }
}

const confirmSchema = z.object({ paymentIntentId: z.string() });

/**
 * POST /api/credits/confirm (BotMuseum /api/confirm-payment): after Stripe
 * redirects back, re-read the PaymentIntent from Stripe with the secret key,
 * verify it, and grant its credits once. Safe to call repeatedly.
 */
export async function confirmPayment(authorization: string | null, rawBody: unknown, deps: CreditsDeps): Promise<Result<{ success: true; creditsAdded: number; balance: number; alreadyConfirmed: boolean }>> {
  if (!deps.stripe) return fail(503, 'payments_not_configured', PAYMENTS_NOT_CONFIGURED);
  const auth = await authenticate(authorization, deps);
  if ('error' in auth) return auth.error;
  const parsed = confirmSchema.safeParse(rawBody);
  if (!parsed.success) return fail(400, 'bad_request', 'Missing payment identifier');
  try {
    const id = resolvePaymentIntentId(parsed.data.paymentIntentId);
    const grant = await deps.store.syncPayment(await fetchPayment(deps.stripe, id, auth.uid), 'confirm');
    if (grant.status === 'other_user') return fail(409, 'other_user', 'This payment was already credited to a different account.');
    return { status: 200, body: { success: true, creditsAdded: grant.credits, balance: grant.balance, alreadyConfirmed: grant.status !== 'granted' } };
  } catch (error) {
    if (error instanceof PaymentValidationError) {
      const status = error.code === 'user_mismatch' ? 403 : error.code === 'not_succeeded' ? 409 : 400;
      return fail(status, error.code, error.message);
    }
    if (isMissing(error)) return fail(404, 'not_found', 'Payment not found.');
    console.error('Payment confirmation failed', error instanceof Error ? error.message : error);
    return fail(500, 'confirm_failed', 'Payment confirmation failed. If you were charged, your credits will be added automatically shortly.');
  }
}

const CHARGE_EVENTS = /^charge\.(refunded|refund\.updated|dispute\.(created|updated|closed|funds_withdrawn|funds_reinstated))$/;

/**
 * POST /api/stripe/webhook: adds credits when the buyer closes the tab before
 * confirmation, and takes them back when a payment is refunded or contested.
 * An event with a valid Stripe signature only says which payment to look at;
 * its state is read from Stripe, so events may arrive twice or out of order.
 */
export async function handleStripeWebhook(rawBody: string, signature: string | null, deps: CreditsDeps): Promise<Result<{ received: true; action: string }>> {
  if (!deps.stripe || !deps.webhookSecret) return fail(503, 'payments_not_configured', 'Stripe webhook is not configured.');
  if (!signature) return fail(400, 'bad_signature', 'Missing Stripe-Signature header.');
  let event: ReturnType<StripeLike['webhooks']['constructEvent']>;
  try {
    event = deps.stripe.webhooks.constructEvent(rawBody, signature, deps.webhookSecret);
  } catch {
    return fail(400, 'bad_signature', 'Invalid Stripe signature.');
  }
  const paid = event.type === 'payment_intent.succeeded';
  if (!paid && !CHARGE_EVENTS.test(event.type)) return { status: 200, body: { received: true, action: 'ignored' } };
  const object = event.data.object as PaymentIntentLike & { payment_intent?: string | { id: string } | null };
  if (paid && object?.metadata?.app !== PAYMENT_APP_TAG) return { status: 200, body: { received: true, action: 'ignored_other_app' } };
  const id = paid ? object.id : typeof object.payment_intent === 'object' ? object.payment_intent?.id : object.payment_intent;
  if (!id) return { status: 200, body: { received: true, action: 'ignored' } };
  try {
    const asOf = Date.now();
    let intent: PaymentIntentLike;
    try {
      intent = await deps.stripe.paymentIntents.retrieve(id, { expand: ['latest_charge'] });
    } catch (error) {
      if (!isMissing(error)) throw error;
      if (!paid) return { status: 200, body: { received: true, action: 'ignored_other_app' } };
      intent = object;
    }
    if (intent.metadata?.app !== PAYMENT_APP_TAG) return { status: 200, body: { received: true, action: 'ignored_other_app' } };
    const grant = await deps.store.syncPayment(await paymentState(deps.stripe, intent, undefined, asOf), 'webhook');
    if (grant.status !== 'other_user' && grant.reversed) await deps.onReversed?.(intent.metadata.userId);
    return { status: 200, body: { received: true, action: grant.status } };
  } catch (error) {
    if (error instanceof PaymentValidationError) {
      console.error('Webhook payment rejected', error.code, id);
      return { status: 200, body: { received: true, action: `rejected_${error.code}` } };
    }
    // Let Stripe retry on storage errors; the grant is idempotent.
    console.error('Webhook grant failed', error instanceof Error ? error.message : error);
    return fail(500, 'grant_failed', 'Could not record the payment.');
  }
}
