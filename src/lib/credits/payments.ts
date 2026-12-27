import { calculateCredits, isAllowedAmount } from './config';

/** Marks PaymentIntents created by OpenTree, so a shared Stripe account's other apps are ignored. */
export const PAYMENT_APP_TAG = 'opentree';

export interface PaymentIntentLike {
  id: string;
  status: string;
  amount: number;
  amount_received?: number;
  currency: string;
  metadata?: Record<string, string> | null;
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

export interface PaymentRecord {
  paymentIntentId: string;
  amountCents: number;
  credits: number;
  createdAt: number;
  source: 'confirm' | 'webhook';
}

export type GrantResult =
  | { status: 'granted'; credits: number; balance: number }
  | { status: 'duplicate'; credits: number; balance: number }
  | { status: 'other_user' };

export type DebitResult = { ok: true; balance: number } | { ok: false; balance: number };

/**
 * Where balances live. Firestore implementation: src/lib/server/creditStore.ts
 * (users/{uid}/billing/credits, users/{uid}/payments/{pi}, payments/{pi},
 * users/{uid}/creditLedger/{key}), all written only by the server.
 */
export interface CreditStore {
  /** Current balance; creates the account with the free credits on first use. */
  balance(uid: string): Promise<number>;
  /** Atomically take `amount` credits, or report the balance if it is too low. `key` must be unique per request. */
  debit(uid: string, amount: number, key: string): Promise<DebitResult>;
  /** Return a debit made with `key`, at most once. False if there was nothing to refund. */
  refund(uid: string, key: string): Promise<boolean>;
  /** Close a debit made with `key` at what was really used, returning the rest. Works once; returns the credits given back. */
  settleDebit(uid: string, key: string, used: number): Promise<number>;
  /** Add a verified payment's credits exactly once, keyed by PaymentIntent ID. */
  grantPayment(payment: VerifiedPayment, source: PaymentRecord['source']): Promise<GrantResult>;
  recentPayments(uid: string, limit: number): Promise<PaymentRecord[]>;
}
