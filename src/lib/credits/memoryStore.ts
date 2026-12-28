import type { PaymentRecord } from './payments';
import { createCreditStore, type CreditBackend, type LedgerEntry, type SavedPayment } from './store';
import { balanceOf, readWallet } from './wallet';

/** In-memory CreditStore with the same rules as the Firestore one, for tests. One transaction runs at a time. */
export function memoryCreditStore(freeCredits = 1000, { testMode = true, now = Date.now }: { testMode?: boolean; now?(): number } = {}) {
  const wallets = new Map<string, Record<string, unknown>>();
  const ledger = new Map<string, LedgerEntry>();
  const globalPayments = new Map<string, SavedPayment>();
  let queue: Promise<unknown> = Promise.resolve();
  const backend: CreditBackend = {
    transact(work) {
      const run = queue.then(() => work({
        wallet: async (uid) => structuredClone(wallets.get(uid) ?? null),
        ledger: async (uid, key) => ledger.get(`${uid}:${key}`) ?? null,
        payment: async (_uid, id) => globalPayments.get(id) ?? null,
        putWallet: (uid, raw) => { wallets.set(uid, structuredClone(raw)); },
        putLedger: (uid, key, entry) => { ledger.set(`${uid}:${key}`, entry); },
        putPayment: (payment) => { globalPayments.set(payment.paymentIntentId, payment); },
      }));
      queue = run.catch(() => undefined);
      return run;
    },
    peek: async (uid) => structuredClone(wallets.get(uid) ?? null),
    async create(uid, raw) { if (!wallets.has(uid)) wallets.set(uid, structuredClone(raw)); },
    payments: async (uid, limit) => [...globalPayments.values()].filter((p) => p.userId === uid).slice(-limit).reverse().map((p): PaymentRecord => ({ ...p, createdAt: 0 })),
  };
  const wallet = (uid: string) => readWallet(wallets.get(uid), freeCredits, now());
  const balances = { get: (uid: string) => (wallets.has(uid) ? balanceOf(wallet(uid), testMode) : undefined) };
  return Object.assign(createCreditStore(backend, { freeCredits, testMode, now }), { balances, wallets, wallet, ledger, globalPayments });
}
