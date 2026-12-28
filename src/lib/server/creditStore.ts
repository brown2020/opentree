import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { getCreditSettings } from '@/lib/credits/config';
import type { CreditStore, PaymentRecord } from '@/lib/credits/payments';
import { createCreditStore, type CreditBackend, type LedgerEntry, type SavedPayment } from '@/lib/credits/store';
import { adminDb } from './firebaseAdmin';
import { stripeMode } from './stripeMode';

/**
 * Credits in Firestore, written only by the server (Admin SDK). Layout follows
 * BotMuseum: a balance doc per user, a global `payments/{pi}` record, and a
 * per-user `users/{uid}/payments/{pi}` copy, all written in one transaction
 * so a payment can never be credited twice.
 *
 *   users/{uid}/billing/credits     the wallet (src/lib/credits/wallet.ts), plus freeCredits, createdAt, updatedAt
 *   users/{uid}/payments/{pi}       { paymentIntentId, amountCents, credits, source, mode, base, net, refundedCents, disputed, createdAt }
 *   payments/{pi}                   same, plus userId (cross-user duplicate guard)
 *   users/{uid}/creditLedger/{key}  { type: 'debit', amount, refunded, returned, createdAt }
 *
 * Firestore rules let the owner read billing and payments, and deny every
 * client write.
 */
function firestoreBackend(fs: () => Firestore): CreditBackend {
  const user = (uid: string) => fs().collection('users').doc(uid);
  const billingRef = (uid: string) => user(uid).collection('billing').doc('credits');
  const ledgerRef = (uid: string, key: string) => user(uid).collection('creditLedger').doc(key);
  const stamp = () => FieldValue.serverTimestamp();
  const first = (isNew: boolean) => (isNew ? { createdAt: stamp() } : {});
  return {
    transact: (work) => fs().runTransaction((tx) => work({
      wallet: async (uid) => (await tx.get(billingRef(uid))).data() ?? null,
      ledger: async (uid, key) => ((await tx.get(ledgerRef(uid, key))).data() as LedgerEntry | undefined) ?? null,
      async payment(uid, id) {
        const [everyone, own] = await Promise.all([tx.get(fs().collection('payments').doc(id)), tx.get(user(uid).collection('payments').doc(id))]);
        const saved = everyone.data() ?? (own.exists ? { ...own.data(), userId: uid } : null);
        return saved as SavedPayment | null;
      },
      putWallet: (uid, raw, isNew) => { tx.set(billingRef(uid), { ...raw, ...first(isNew), updatedAt: stamp() }); },
      putLedger: (uid, key, entry) => { tx.set(ledgerRef(uid, key), { type: 'debit', ...entry, ...(entry.refunded ? { refundedAt: stamp() } : { createdAt: stamp() }) }, { merge: true }); },
      putPayment({ userId, ...payment }, isNew) {
        const record = { ...payment, ...first(isNew), checkedAt: stamp() };
        tx.set(fs().collection('payments').doc(payment.paymentIntentId), { ...record, userId }, { merge: true });
        tx.set(user(userId).collection('payments').doc(payment.paymentIntentId), record, { merge: true });
      },
    })),
    peek: async (uid) => (await billingRef(uid).get()).data() ?? null,
    async create(uid, raw) {
      // `create` never overwrites, so pages asking at the same moment cannot block each other or grant twice.
      try {
        await billingRef(uid).create({ ...raw, createdAt: stamp(), updatedAt: stamp() });
      } catch (error) {
        if (!(await billingRef(uid).get()).exists) throw error;
      }
    },
    async payments(uid, limit) {
      const snap = await user(uid).collection('payments').orderBy('createdAt', 'desc').limit(limit).get();
      return snap.docs.map((d): PaymentRecord => {
        const p = d.data();
        return {
          paymentIntentId: d.id, amountCents: Number(p.amountCents) || 0, credits: Number(p.credits) || 0, createdAt: p.createdAt?.toMillis?.() ?? 0,
          source: p.source === 'webhook' ? 'webhook' : 'confirm',
          ...(p.mode === 'live' || p.mode === 'test' ? { mode: p.mode } : {}),
          ...(p.refundedCents ? { refundedCents: Number(p.refundedCents) } : {}), ...(p.disputed ? { disputed: true } : {}),
        };
      });
    },
  };
}

export function firestoreCreditStore(db?: Firestore): CreditStore {
  return createCreditStore(firestoreBackend(() => (db ??= adminDb())), { freeCredits: getCreditSettings().freeCredits, testMode: stripeMode().testCredits });
}
