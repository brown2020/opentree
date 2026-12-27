import { FieldValue, type Firestore, type Transaction } from 'firebase-admin/firestore';
import type { CreditStore, PaymentRecord } from '@/lib/credits/payments';
import { adminDb } from './firebaseAdmin';

/**
 * Credits in Firestore, written only by the server (Admin SDK). Layout follows
 * BotMuseum: a balance doc per user, a global `payments/{pi}` record, and a
 * per-user `users/{uid}/payments/{pi}` copy, all written in one transaction
 * so a payment can never be credited twice.
 *
 *   users/{uid}/billing/credits     { credits, freeCredits, purchased, spent, createdAt, updatedAt }
 *   users/{uid}/payments/{pi}       { paymentIntentId, amountCents, credits, source, createdAt }
 *   payments/{pi}                   same, plus userId (cross-user duplicate guard)
 *   users/{uid}/creditLedger/{key}  { type: 'debit', amount, refunded, createdAt }
 *
 * Firestore rules let the owner read billing and payments, and deny every
 * client write.
 */
export function firestoreCreditStore(freeCredits: number, db?: Firestore): CreditStore {
  const fs = () => (db ??= adminDb());
  const billingRef = (uid: string) => fs().collection('users').doc(uid).collection('billing').doc('credits');

  /** Balance inside a transaction, creating the account with free credits if needed. */
  const readBalance = async (tx: Transaction, uid: string) => {
    const snap = await tx.get(billingRef(uid));
    if (snap.exists) return { balance: Number(snap.get('credits')) || 0, exists: true };
    return { balance: freeCredits, exists: false };
  };

  const initFields = (exists: boolean) =>
    exists ? {} : { freeCredits, purchased: 0, spent: 0, createdAt: FieldValue.serverTimestamp() };

  /** Return part or all of a debit, once. Null when there is no open debit under that key. */
  const giveBack = async (uid: string, key: string, share: (amount: number) => number): Promise<number | null> => {
    const ledgerRef = fs().collection('users').doc(uid).collection('creditLedger').doc(key);
    return fs().runTransaction(async (tx) => {
      const entry = await tx.get(ledgerRef);
      if (!entry.exists || entry.get('refunded') === true) return null;
      const amount = share(Number(entry.get('amount')) || 0);
      if (amount > 0) {
        const { balance, exists } = await readBalance(tx, uid);
        tx.set(
          billingRef(uid),
          { credits: balance + amount, spent: FieldValue.increment(-amount), ...initFields(exists), updatedAt: FieldValue.serverTimestamp() },
          { merge: true }
        );
      }
      tx.update(ledgerRef, { refunded: true, refundedCredits: amount, refundedAt: FieldValue.serverTimestamp() });
      return amount;
    });
  };

  return {
    async balance(uid) {
      const snap = await billingRef(uid).get();
      if (snap.exists) return Number(snap.get('credits')) || 0;
      // `create` never overwrites, so pages asking at the same moment cannot block each other or grant twice.
      try {
        await billingRef(uid).create({ credits: freeCredits, ...initFields(false), updatedAt: FieldValue.serverTimestamp() });
        return freeCredits;
      } catch (error) {
        const existing = await billingRef(uid).get();
        if (!existing.exists) throw error;
        return Number(existing.get('credits')) || 0;
      }
    },

    async debit(uid, amount, key) {
      const ledgerRef = fs().collection('users').doc(uid).collection('creditLedger').doc(key);
      return fs().runTransaction(async (tx) => {
        const { balance, exists } = await readBalance(tx, uid);
        const prior = await tx.get(ledgerRef);
        if (prior.exists) return { ok: true as const, balance };
        if (balance < amount) {
          if (!exists) tx.set(billingRef(uid), { credits: balance, ...initFields(false), updatedAt: FieldValue.serverTimestamp() });
          return { ok: false as const, balance };
        }
        tx.set(
          billingRef(uid),
          { credits: balance - amount, spent: FieldValue.increment(amount), ...initFields(exists), updatedAt: FieldValue.serverTimestamp() },
          { merge: true }
        );
        tx.set(ledgerRef, { type: 'debit', amount, refunded: false, createdAt: FieldValue.serverTimestamp() });
        return { ok: true as const, balance: balance - amount };
      });
    },

    async refund(uid, key) {
      return (await giveBack(uid, key, (amount) => amount)) !== null;
    },

    async settleDebit(uid, key, used) {
      return (await giveBack(uid, key, (amount) => Math.max(0, amount - Math.max(0, Math.ceil(used))))) ?? 0;
    },

    async grantPayment(payment, source) {
      const globalRef = fs().collection('payments').doc(payment.paymentIntentId);
      const userPaymentRef = fs().collection('users').doc(payment.userId).collection('payments').doc(payment.paymentIntentId);
      return fs().runTransaction(async (tx) => {
        const [globalSnap, userSnap] = await Promise.all([tx.get(globalRef), tx.get(userPaymentRef)]);
        const { balance, exists } = await readBalance(tx, payment.userId);
        if (globalSnap.exists) {
          if (globalSnap.get('userId') !== payment.userId) return { status: 'other_user' as const };
          return { status: 'duplicate' as const, credits: Number(globalSnap.get('credits')) || payment.credits, balance };
        }
        if (userSnap.exists) return { status: 'duplicate' as const, credits: Number(userSnap.get('credits')) || payment.credits, balance };
        const record = {
          paymentIntentId: payment.paymentIntentId,
          amountCents: payment.amountCents,
          currency: payment.currency,
          credits: payment.credits,
          source,
          createdAt: FieldValue.serverTimestamp(),
        };
        tx.set(
          billingRef(payment.userId),
          { credits: balance + payment.credits, purchased: FieldValue.increment(payment.credits), ...initFields(exists), updatedAt: FieldValue.serverTimestamp() },
          { merge: true }
        );
        tx.set(globalRef, { ...record, userId: payment.userId });
        tx.set(userPaymentRef, record);
        return { status: 'granted' as const, credits: payment.credits, balance: balance + payment.credits };
      });
    },

    async recentPayments(uid, limit) {
      const snap = await fs().collection('users').doc(uid).collection('payments').orderBy('createdAt', 'desc').limit(limit).get();
      return snap.docs.map((d): PaymentRecord => ({
        paymentIntentId: d.id,
        amountCents: Number(d.get('amountCents')) || 0,
        credits: Number(d.get('credits')) || 0,
        createdAt: d.get('createdAt')?.toMillis?.() ?? 0,
        source: d.get('source') === 'webhook' ? 'webhook' : 'confirm',
      }));
    },
  };
}
