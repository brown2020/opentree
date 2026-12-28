import type { CreditStore, Funds, Held, PaymentRecord, PaymentSource } from './payments';
import { applyPayment, balanceOf, closeHold, openHold, readWallet, walletFields, type Hold, type PaymentBook, type Wallet } from './wallet';

type Raw = Record<string, unknown>;
/** `held` marks debits whose details are in the wallet. */
export interface LedgerEntry { amount: number; refunded: boolean; held?: boolean }
export interface SavedPayment extends Omit<PaymentRecord, 'createdAt'>, Partial<Pick<PaymentBook, 'base' | 'net'>> { userId: string; currency: string }

/** One transaction. All reads come before the first write. */
export interface CreditTransaction {
  wallet(uid: string): Promise<Raw | null>;
  ledger(uid: string, key: string): Promise<LedgerEntry | null>;
  payment(uid: string, id: string): Promise<SavedPayment | null>;
  /** Replaces the whole wallet, so finished holds are gone from it. */
  putWallet(uid: string, raw: Raw, isNew: boolean): void;
  putLedger(uid: string, key: string, entry: LedgerEntry & { returned?: number }): void;
  putPayment(payment: SavedPayment, isNew: boolean): void;
}

export interface CreditBackend {
  transact<T>(work: (tx: CreditTransaction) => Promise<T>): Promise<T>;
  /** The wallet as saved, outside a transaction. */
  peek(uid: string): Promise<Raw | null>;
  /** Save a first wallet unless there is one. */
  create(uid: string, raw: Raw): Promise<void>;
  payments(uid: string, limit: number): Promise<PaymentRecord[]>;
}

export interface CreditStoreOptions {
  freeCredits: number;
  /** Whether credits from Stripe test payments can be used here. */
  testMode: boolean;
  now?(): number;
}

const heldOf = (h: Hold): Held => ({ capped: h.test + h.free + h.unverified, paid: h.paid, cappedUsd: h.cappedUsd, paidUsd: h.paidUsd });

/** The credit store over any transactional database. */
export function createCreditStore(backend: CreditBackend, { freeCredits, testMode, now = Date.now }: CreditStoreOptions): CreditStore {
  const fresh = (): Raw => ({ ...walletFields(readWallet(null, freeCredits, now())), freeCredits });
  const read = async (tx: CreditTransaction, uid: string) => {
    const raw = await tx.wallet(uid);
    return { wallet: readWallet(raw, freeCredits, now()), save: (w: Wallet) => tx.putWallet(uid, { ...(raw ?? { freeCredits }), ...walletFields(w) }, !raw) };
  };

  const funds = async (uid: string): Promise<Funds> => {
    let raw = await backend.peek(uid);
    if (!raw) {
      await backend.create(uid, fresh());
      raw = await backend.peek(uid);
    }
    const w = readWallet(raw, freeCredits, now());
    return { balance: balanceOf(w, testMode), paid: w.paid, unverified: w.unverified, blocked: w.disputed.length > 0 && w.owed > 0 };
  };

  const close = (uid: string, key: string, use: Parameters<typeof closeHold>[2]) => backend.transact(async (tx) => {
    const { wallet, save } = await read(tx, uid);
    const entry = await tx.ledger(uid, key);
    if (wallet.holds[key]) {
      const { wallet: next, returned } = closeHold(wallet, key, use);
      save(next);
      tx.putLedger(uid, key, { amount: entry?.amount ?? 0, held: true, refunded: true, returned });
      return returned;
    }
    if (!entry || entry.refunded) return null;
    // A hold that is gone was given back when its request was thought dead. One that never was is from an older version of the app.
    const returned = entry.held ? 0 : Math.max(0, entry.amount - Math.max(0, Math.ceil(use.credits)));
    if (returned > 0) save({ ...wallet, credits: wallet.credits + returned, spent: wallet.spent - returned });
    tx.putLedger(uid, key, { ...entry, refunded: true, returned });
    return returned;
  });

  return {
    funds,
    async balance(uid) { return (await funds(uid)).balance; },

    debit: (uid, amount, key, terms) => backend.transact(async (tx) => {
      const { wallet, save } = await read(tx, uid);
      const prior = await tx.ledger(uid, key);
      const balance = balanceOf(wallet, testMode);
      if (prior) {
        const hold = wallet.holds[key];
        return { ok: true as const, balance, held: hold ? heldOf(hold) : { capped: 0, paid: 0, cappedUsd: 0, paidUsd: 0 } };
      }
      const opened = openHold(wallet, key, { credits: amount, usd: terms?.usd ?? 0, maxCapped: terms?.maxCapped ?? Infinity, testMode, keep: terms?.keep }, now());
      if (!opened.ok) {
        save(wallet);
        return { ok: false as const, balance, reason: opened.reason };
      }
      save(opened.wallet);
      tx.putLedger(uid, key, { amount, held: true, refunded: false });
      return { ok: true as const, balance: balanceOf(opened.wallet, testMode), held: heldOf(opened.hold) };
    }),

    async refund(uid, key, costUsd = 0) { return (await close(uid, key, { credits: 0, costUsd })) !== null; },
    async settleDebit(uid, key, used, spent) { return (await close(uid, key, { costUsd: 0, ...spent, credits: used })) ?? 0; },

    syncPayment: (payment, source: PaymentSource) => backend.transact(async (tx) => {
      const { wallet, save } = await read(tx, payment.userId);
      const saved = await tx.payment(payment.userId, payment.paymentIntentId);
      if (saved && saved.userId !== payment.userId) return { status: 'other_user' as const };
      const known = !saved ? null : saved.mode ? { mode: saved.mode, base: saved.base ?? saved.credits, net: saved.net ?? saved.credits, refundedCents: saved.refundedCents ?? 0, disputed: saved.disputed ?? false } : 'unsorted' as const;
      const credits = saved?.credits ?? payment.credits;
      if (saved?.asOf && payment.asOf && payment.asOf < saved.asOf) return { status: 'duplicate' as const, credits, balance: balanceOf(wallet, testMode), reversed: false };
      const { wallet: next, book, change } = applyPayment(wallet, known, payment);
      const { paymentIntentId, userId, amountCents, currency } = payment;
      save(next);
      tx.putPayment({ paymentIntentId, userId, amountCents, currency, credits, source: saved?.source ?? source, ...(payment.asOf ? { asOf: payment.asOf } : {}), ...book }, !saved);
      return { status: !saved ? 'granted' as const : change === 0 ? 'duplicate' as const : 'adjusted' as const, credits, balance: balanceOf(next, testMode), reversed: change < 0 };
    }),

    recentPayments: (uid, limit) => backend.payments(uid, limit),
  };
}
