/**
 * The arithmetic of one person's credits. Pure: the store runs it inside a
 * transaction, on Firestore or in memory.
 *
 * Every credit is worth the same to the person, but not to the site. Paid
 * credits come from a payment Stripe confirmed in live mode, so they pay for
 * their own AI use. All others (free, test, or bought before the payment mode
 * was recorded) share the site's small monthly allowance for free use.
 */

/** Credits held for a request that died are given back after this long. No request can run longer. */
export const HOLD_TTL_MS = 10 * 60 * 1000;

/** Credits taken for work in progress, by where they came from. */
export interface Hold {
  at: number;
  /** Research runs for hours, so its credits stay held until it says it is done. */
  keep?: boolean;
  test: number;
  free: number;
  unverified: number;
  paid: number;
  /** The most the work may cost the site's allowance, and the person's own purchases. */
  cappedUsd: number;
  paidUsd: number;
}

export interface Wallet {
  /** Free, unverified, and paid credits together. Test credits are never in here. */
  credits: number;
  paid: number;
  unverified: number;
  test: number;
  /** Bought in total, and how much of that this code has sorted into paid or unverified. */
  purchased: number;
  purchasedSeen: number;
  spent: number;
  /** Refunded credits that were being used at the time. Paid from what that work gives back. */
  owed: number;
  /** What the person's payments can still spend on AI, in dollars. Nobody can spend more than they paid. */
  fundsUsd: number;
  holds: Record<string, Hold>;
  /** Payments the buyer's bank is contesting, or has taken back. */
  disputed: string[];
}

export type RefusalReason = 'credits' | 'allowance' | 'funds';

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const whole = (value: unknown) => Math.max(0, Math.round(num(value)));
const usd = (value: number) => Math.round(value * 1e6) / 1e6;
const cappedOf = (h: Hold) => h.test + h.free + h.unverified;

/**
 * Read a wallet as saved. Older versions of the app share the database and
 * only know the total, so what they added or took is worked out here: spending
 * is taken from free credits first, and purchases count as unverified until
 * Stripe has been asked about them.
 */
export function readWallet(raw: Record<string, unknown> | null | undefined, freeCredits: number, now: number): Wallet {
  if (!raw) return { credits: freeCredits, paid: 0, unverified: 0, test: 0, purchased: 0, purchasedSeen: 0, spent: 0, owed: 0, fundsUsd: 0, holds: {}, disputed: [] };
  const credits = whole(raw.credits);
  const purchased = whole(raw.purchased);
  const purchasedSeen = Math.min(purchased, whole(raw.purchasedSeen));
  const paid = Math.min(credits, whole(raw.paid));
  let wallet: Wallet = {
    credits, paid,
    unverified: Math.min(credits - paid, whole(raw.unverified) + purchased - purchasedSeen),
    test: whole(raw.testCredits),
    purchased, purchasedSeen: purchased,
    spent: num(raw.spent), owed: whole(raw.owed), fundsUsd: num(raw.fundsUsd),
    holds: { ...(raw.holds as Record<string, Hold> | undefined) },
    disputed: Array.isArray(raw.disputed) ? (raw.disputed as string[]) : [],
  };
  // The request behind the hold died. The person gets their credits back; what it may have cost still counts.
  for (const [key, hold] of Object.entries(wallet.holds)) {
    if (!hold.keep && now - hold.at > HOLD_TTL_MS) wallet = closeHold(wallet, key, { credits: 0, costUsd: hold.cappedUsd + hold.paidUsd }).wallet;
  }
  return wallet;
}

/** The fields to save. `testCredits` keeps its long name because the owner can read this document. */
export const walletFields = ({ test, fundsUsd, ...rest }: Wallet) => ({ ...rest, testCredits: test, fundsUsd: usd(fundsUsd) });

/** Everything the person can use here. Test credits count only where Stripe is in test mode. */
export const balanceOf = (w: Wallet, testMode: boolean) => w.credits + (testMode ? w.test : 0);

export interface HoldTerms {
  credits: number;
  /** The most this can cost in AI use. */
  usd: number;
  /** How many of the credits may come from the site's allowance. */
  maxCapped: number;
  testMode: boolean;
  keep?: boolean;
}

/** Take credits for some work: the ones that use the site's allowance first, so bought ones last longest. */
export function openHold(w: Wallet, key: string, terms: HoldTerms, now: number): { ok: true; wallet: Wallet; hold: Hold } | { ok: false; reason: RefusalReason } {
  const { credits, testMode } = terms;
  const available = { test: testMode ? w.test : 0, free: w.credits - w.paid - w.unverified, unverified: w.unverified };
  const capped = Math.max(0, Math.min(credits, Math.floor(terms.maxCapped), available.test + available.free + available.unverified));
  const paid = credits - capped;
  if (credits > balanceOf(w, testMode)) return { ok: false, reason: 'credits' };
  if (paid > w.paid) return { ok: false, reason: 'allowance' };
  const paidUsd = credits > 0 ? usd((terms.usd * paid) / credits) : 0;
  if (paid > 0 && paidUsd > w.fundsUsd + 1e-6) return { ok: false, reason: 'funds' };
  const test = Math.min(capped, available.test);
  const free = Math.min(capped - test, available.free);
  const unverified = capped - test - free;
  const hold: Hold = { at: now, ...(terms.keep ? { keep: true } : {}), test, free, unverified, paid, cappedUsd: usd(Math.max(0, terms.usd - paidUsd)), paidUsd };
  return {
    ok: true, hold,
    wallet: {
      ...w, credits: w.credits - free - unverified - paid, paid: w.paid - paid, unverified: w.unverified - unverified, test: w.test - test,
      spent: w.spent + free + unverified + paid, fundsUsd: w.fundsUsd - paidUsd, holds: { ...w.holds, [key]: hold },
    },
  };
}

export interface HoldUse {
  /** Credits really used. */
  credits: number;
  /** What it really cost in AI use. Without it, the most it could have cost. */
  costUsd?: number;
  /** For work that kept track itself: the part done on bought credits. */
  paid?: { credits: number; usd: number };
}

/** What some work cost the site's allowance and what it cost the person's purchases. The allowance goes first, as far as it was held. */
export function splitCost(hold: Pick<Hold, 'paid' | 'cappedUsd'>, costUsd: number): { cappedUsd: number; paidUsd: number } {
  const cappedUsd = hold.paid > 0 ? Math.min(costUsd, hold.cappedUsd) : costUsd;
  return { cappedUsd, paidUsd: costUsd - cappedUsd };
}

/** Finish a hold: keep what was used and put the rest back where it came from. */
export function closeHold(w: Wallet, key: string, use: HoldUse): { wallet: Wallet; returned: number } {
  const hold = w.holds[key];
  if (!hold) return { wallet: w, returned: 0 };
  const used = Math.min(cappedOf(hold) + hold.paid, Math.max(0, Math.ceil(use.credits)));
  const usedPaid = Math.min(hold.paid, use.paid ? Math.max(0, Math.ceil(use.paid.credits)) : Math.max(0, used - cappedOf(hold)));
  let left = Math.min(cappedOf(hold), Math.max(0, used - usedPaid));
  const back = { test: 0, free: 0, unverified: 0 };
  for (const kind of ['test', 'free', 'unverified'] as const) {
    const taken = Math.min(left, hold[kind]);
    left -= taken;
    back[kind] = hold[kind] - taken;
  }
  const paidUsd = use.paid ? use.paid.usd : use.costUsd === undefined ? hold.paidUsd : splitCost(hold, use.costUsd).paidUsd;
  const paidBack = hold.paid - usedPaid;
  const repaid = Math.min(w.owed, paidBack);
  const holds = { ...w.holds };
  delete holds[key];
  const real = back.free + back.unverified + paidBack - repaid;
  return {
    returned: real + back.test,
    wallet: {
      ...w, holds, credits: w.credits + real, paid: w.paid + paidBack - repaid, unverified: w.unverified + back.unverified, test: w.test + back.test,
      owed: w.owed - repaid, spent: w.spent - real - repaid, fundsUsd: w.fundsUsd + hold.paidUsd - paidUsd,
    },
  };
}

/** What Stripe says about a payment now. */
export interface PaymentFacts {
  paymentIntentId: string;
  amountCents: number;
  credits: number;
  live: boolean;
  refundedCents: number;
  /** The buyer's bank is contesting the payment or has taken it back. */
  disputed: boolean;
}

/** What the wallet has counted for a payment so far. */
export interface PaymentBook {
  /** Absent on payments recorded before the mode was. */
  mode?: 'live' | 'test';
  /** The credits this payment stands for: all it bought, or what was left of an older one when it was checked. */
  base: number;
  /** How many of those are granted now, after refunds. */
  net: number;
  refundedCents: number;
  disputed: boolean;
}

/**
 * Make the wallet agree with what Stripe says about one payment. Running it
 * again changes nothing. `known` is what was recorded before: null for a new
 * payment, `'unsorted'` for one recorded without its mode.
 */
export function applyPayment(w: Wallet, known: PaymentBook | 'unsorted' | null, facts: PaymentFacts): { wallet: Wallet; book: PaymentBook; change: number } {
  const mode = facts.live ? 'live' as const : 'test' as const;
  let wallet = { ...w };
  let book: PaymentBook;
  if (known === 'unsorted') {
    // Part of an older pack may be spent already, on the site's allowance. Only what is left becomes paid.
    const base = Math.min(facts.credits, wallet.unverified);
    wallet.unverified -= base;
    if (facts.live) {
      wallet.paid += base;
      wallet.fundsUsd += (facts.amountCents / 100) * (base / facts.credits);
    } else {
      wallet.credits -= base;
      wallet.test += base;
    }
    book = { mode, base, net: base, refundedCents: 0, disputed: false };
  } else if (known) {
    book = known;
  } else {
    book = { mode, base: facts.credits, net: 0, refundedCents: 0, disputed: false };
    if (facts.live) {
      if (wallet.disputed.length === 0) {
        // An earlier refund is between the buyer and the site; it must not eat a new pack. Only what is still in use can come back.
        const inUse = Object.values(wallet.holds).reduce((sum, h) => sum + h.paid, 0);
        wallet.owed = Math.min(wallet.owed, inUse);
        wallet.fundsUsd = Math.max(0, wallet.fundsUsd);
      }
      wallet.purchased += facts.credits;
      wallet.purchasedSeen += facts.credits;
    }
  }

  const kept = facts.disputed ? 0 : 1 - Math.min(facts.amountCents, Math.max(0, facts.refundedCents)) / facts.amountCents;
  const net = Math.floor(book.base * kept + 1e-9);
  const change = net - book.net;
  if (book.mode === 'test') wallet.test = Math.max(0, wallet.test + change);
  else {
    const share = book.base > 0 ? change / facts.credits : 0;
    wallet = { ...wallet, fundsUsd: wallet.fundsUsd + (facts.amountCents / 100) * share, disputed: wallet.disputed.filter((id) => id !== facts.paymentIntentId) };
    if (facts.disputed) wallet.disputed.push(facts.paymentIntentId);
    if (change < 0) {
      const taken = Math.min(wallet.paid, -change);
      wallet.paid -= taken;
      wallet.credits -= taken;
      wallet.owed += -change - taken;
    } else if (change > 0) {
      // A new pack goes to the buyer whole. One given back after a dispute first settles what that dispute left owing.
      const repaid = known ? Math.min(wallet.owed, change) : 0;
      wallet.owed -= repaid;
      wallet.paid += change - repaid;
      wallet.credits += change - repaid;
    }
  }
  const next: PaymentBook = { ...book, net, refundedCents: facts.refundedCents, disputed: facts.disputed };
  return { wallet, book: next, change };
}
