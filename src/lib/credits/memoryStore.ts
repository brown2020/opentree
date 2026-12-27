import type { CreditStore, PaymentRecord, VerifiedPayment } from './payments';

/** In-memory CreditStore with the same semantics as the Firestore one, for tests. */
export function memoryCreditStore(freeCredits = 1000) {
  const balances = new Map<string, number>();
  const ledger = new Map<string, { uid: string; amount: number; refunded: boolean }>();
  const globalPayments = new Map<string, VerifiedPayment & { source: PaymentRecord['source'] }>();
  const bal = (uid: string) => balances.get(uid) ?? freeCredits;
  const store: CreditStore = {
    async balance(uid) {
      balances.set(uid, bal(uid));
      return bal(uid);
    },
    async debit(uid, amount, key) {
      const k = `${uid}:${key}`;
      if (ledger.has(k)) return { ok: true, balance: bal(uid) };
      if (bal(uid) < amount) return { ok: false, balance: bal(uid) };
      balances.set(uid, bal(uid) - amount);
      ledger.set(k, { uid, amount, refunded: false });
      return { ok: true, balance: bal(uid) };
    },
    async refund(uid, key) {
      const entry = ledger.get(`${uid}:${key}`);
      if (!entry || entry.refunded) return false;
      entry.refunded = true;
      balances.set(uid, bal(uid) + entry.amount);
      return true;
    },
    async settleDebit(uid, key, used) {
      const entry = ledger.get(`${uid}:${key}`);
      if (!entry || entry.refunded) return 0;
      entry.refunded = true;
      const back = Math.max(0, entry.amount - Math.max(0, Math.ceil(used)));
      balances.set(uid, bal(uid) + back);
      return back;
    },
    async grantPayment(payment, source) {
      const existing = globalPayments.get(payment.paymentIntentId);
      if (existing) {
        if (existing.userId !== payment.userId) return { status: 'other_user' };
        return { status: 'duplicate', credits: existing.credits, balance: bal(payment.userId) };
      }
      globalPayments.set(payment.paymentIntentId, { ...payment, source });
      balances.set(payment.userId, bal(payment.userId) + payment.credits);
      return { status: 'granted', credits: payment.credits, balance: bal(payment.userId) };
    },
    async recentPayments(uid, limit) {
      return [...globalPayments.values()]
        .filter((p) => p.userId === uid)
        .slice(-limit)
        .reverse()
        .map((p) => ({ paymentIntentId: p.paymentIntentId, amountCents: p.amountCents, credits: p.credits, createdAt: 0, source: p.source }));
    },
  };
  return Object.assign(store, { balances, ledger, globalPayments });
}
