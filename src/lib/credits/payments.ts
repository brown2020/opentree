import { calculateCredits, isAllowedAmount } from './config';
import type { HoldUse, RefusalReason } from './wallet';

/** Marks PaymentIntents created by OpenTree, so a shared Stripe account's other apps are ignored. */
export const PAYMENT_APP_TAG = 'opentree';

export interface PaymentIntentLike {
  id: string;
  status: string;
  amount: number;
  amount_received?: number;
  currency: string;
  metadata?: Record<string, string> | null;
  /** Missing counts as test mode, so it can never stand in for real money. */
  livemode?: boolean;
  latest_charge?: { amount_refunded?: number; disputed?: boolean } | string | null;
}

export interface VerifiedPayment {
  paymentIntentId: string;
  userId: string;
  amountCents: number;
  currency: string;
  credits: number;
}

export type PaymentErrorCode =
  | 'bad_identifier'
  | 'not_opentree'
  | 'missing_user'
  | 'user_mismatch'
  | 'not_succeeded'
  | 'bad_amount';

export class PaymentValidationError extends Error {
  constructor(public readonly code: PaymentErrorCode, message: string) {
    super(message);
    this.name = 'PaymentValidationError';
  }
}

/** BotMuseum's resolvePaymentIntentId. */
export function resolvePaymentIntentId(id: unknown): string {
  if (typeof id !== 'string' || !/^pi_[A-Za-z0-9_]{6,}$/.test(id)) {
    throw new PaymentValidationError('bad_identifier', 'Unsupported payment identifier');
  }
  return id;
}

/**
 * BotMuseum's validatePaymentMetadata + validatePaymentStatus, tightened for
 * OpenTree: the intent must be ours (metadata.app), belong to the expected
 * user, have succeeded, be in USD, and be one of the allowed pack amounts
 * (every OpenTree intent is created for a pack). Credits come from the
 * amount Stripe actually received, never from client input or metadata.
 */
export function verifyPaymentIntent(pi: PaymentIntentLike, expectedUserId?: string): VerifiedPayment {
  resolvePaymentIntentId(pi.id);
  const meta = pi.metadata ?? {};
  if (meta.app !== PAYMENT_APP_TAG) throw new PaymentValidationError('not_opentree', 'This payment was not made in OpenTree');
  const userId = meta.userId;
  if (!userId) throw new PaymentValidationError('missing_user', 'Payment is missing user metadata');
  if (expectedUserId && userId !== expectedUserId) throw new PaymentValidationError('user_mismatch', 'Payment user ID mismatch');
  if (pi.status !== 'succeeded') throw new PaymentValidationError('not_succeeded', `Payment not successful. Status: ${pi.status}`);
  const received = pi.amount_received ?? pi.amount;
  if (pi.currency !== 'usd' || received !== pi.amount || !isAllowedAmount(pi.amount)) {
    throw new PaymentValidationError('bad_amount', 'Unsupported payment amount');
  }
  return { paymentIntentId: pi.id, userId, amountCents: pi.amount, currency: pi.currency, credits: calculateCredits(pi.amount) };
}

/** What Stripe says about one of our payments: verified as above, and what has happened to the money since. */
export interface PaymentState extends VerifiedPayment {
  live: boolean;
  refundedCents: number;
  /** The buyer's bank is contesting the payment, or has taken it back. */
  disputed: boolean;
  /** When Stripe was asked, so an older answer that arrives late changes nothing. */
  asOf?: number;
}

export interface PaymentRecord {
  paymentIntentId: string;
  amountCents: number;
  credits: number;
  createdAt: number;
  source: PaymentSource;
  /** Absent on payments recorded before the mode was. */
  mode?: 'live' | 'test';
  refundedCents?: number;
  disputed?: boolean;
  asOf?: number;
}
export type PaymentSource = 'confirm' | 'webhook';

export type SyncResult =
  | { status: 'granted' | 'duplicate' | 'adjusted'; credits: number; balance: number; /** Bought credits were taken back. */ reversed: boolean }
  | { status: 'other_user' };

/** Credits taken for one piece of work, and whose money it may spend. */
export interface Held { capped: number; paid: number; cappedUsd: number; paidUsd: number }
export type DebitResult = { ok: true; balance: number; held: Held } | { ok: false; balance: number; reason: RefusalReason };

export interface DebitTerms {
  /** The most this can cost in AI use. */
  usd: number;
  /** How many of the credits may use the site's monthly allowance. The rest must be bought ones. */
  maxCapped: number;
  /** Research runs for hours: hold its credits until it says it is done. */
  keep?: boolean;
}

export interface Funds {
  balance: number;
  /** The part that was bought, and so works when the site's monthly allowance is used up. */
  paid: number;
  /** Older purchases that Stripe has not been asked about yet. */
  unverified: number;
  /** A purchase is contested and credits from it are owed. No new purchases until that is settled. */
  blocked: boolean;
}

/**
 * Where balances live. Firestore implementation: src/lib/server/creditStore.ts
 * (users/{uid}/billing/credits, users/{uid}/payments/{pi}, payments/{pi},
 * users/{uid}/creditLedger/{key}), all written only by the server.
 */
export interface CreditStore {
  /** Current balance; creates the account with the free credits on first use. */
  balance(uid: string): Promise<number>;
  funds(uid: string): Promise<Funds>;
  /** Atomically take `amount` credits, or say why not. `key` must be unique per request. */
  debit(uid: string, amount: number, key: string, terms?: DebitTerms): Promise<DebitResult>;
  /** Return a debit made with `key`, at most once. What the failed work cost still counts. False if there was nothing to refund. */
  refund(uid: string, key: string, costUsd?: number): Promise<boolean>;
  /** Close a debit made with `key` at what was really used, returning the rest. Works once; returns the credits given back. */
  settleDebit(uid: string, key: string, used: number, spent?: Omit<HoldUse, 'credits'>): Promise<number>;
  /** Make the balance agree with what Stripe says about a payment. A new payment's credits are added exactly once, keyed by PaymentIntent ID. */
  syncPayment(payment: PaymentState, source: PaymentSource): Promise<SyncResult>;
  recentPayments(uid: string, limit: number): Promise<PaymentRecord[]>;
}
