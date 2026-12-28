import { modelPrice } from './config';

/** Calendar month in UTC, e.g. "2026-12". Budgets reset when it changes. */
export function monthKey(now: Date): string {
  return now.toISOString().slice(0, 7);
}

/** Rough token count for budgeting: about 3.5 characters per token for English prose and JSON-ish text. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const price = modelPrice(model);
  return inputTokens * price.input + outputTokens * price.output;
}

export const RATE_LIMITS = {
  perMinute: 5,
  perDay: 60,
};

/** A reservation older than this belongs to a request that died; it no longer holds budget. */
export const RESERVATION_TTL_MS = 5 * 60 * 1000;

export interface MonthUsage {
  costUsd: number;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  reservations: Record<string, { usd: number; at: number }>;
  /** AI use that people paid for themselves. For information: it does not count against the monthly budget. */
  paidUsd?: number;
}

export interface UserUsage {
  minuteStart: number;
  minuteCount: number;
  day: string;
  dayCount: number;
  costUsd: number;
  requests: number;
}

export const EMPTY_MONTH: MonthUsage = { costUsd: 0, requests: 0, inputTokens: 0, outputTokens: 0, reservations: {} };
export const EMPTY_USER: UserUsage = { minuteStart: 0, minuteCount: 0, day: '', dayCount: 0, costUsd: 0, requests: 0 };

export type ReserveResult =
  | { ok: true; month: MonthUsage; user: UserUsage }
  | { ok: false; code: 'budget_exhausted' | 'rate_limited'; message: string; retryAfterSeconds?: number };

function liveReservations(month: MonthUsage, now: number): Record<string, { usd: number; at: number }> {
  return Object.fromEntries(Object.entries(month.reservations ?? {}).filter(([, r]) => now - r.at < RESERVATION_TTL_MS));
}

/** Spent plus held-for-running-requests, in USD. */
export function committedUsd(month: MonthUsage, now: number): number {
  return month.costUsd + Object.values(liveReservations(month, now)).reduce((s, r) => s + r.usd, 0);
}

/**
 * Decide whether a request may run and, if so, hold its worst-case cost
 * against the monthly budget and count it against the user's rate limits.
 * Pure: the caller runs it inside a Firestore transaction.
 */
export function reserve(input: {
  month: MonthUsage;
  user: UserUsage;
  requestId: string;
  maxCostUsd: number;
  capUsd: number;
  now: number;
  /** Work the server does for a run the user already paid for: held against the month, not counted as a request. */
  background?: boolean;
  /** Paid for with bought credits: outside the monthly budget and the daily limit, which exist to share free use fairly. */
  paid?: boolean;
}): ReserveResult {
  const { month, user, requestId, maxCostUsd, capUsd, now, background, paid } = input;
  const reservations = liveReservations(month, now);
  const committed = month.costUsd + Object.values(reservations).reduce((s, r) => s + r.usd, 0);
  if (!paid && committed + maxCostUsd > capUsd) {
    return {
      ok: false,
      code: 'budget_exhausted',
      message: `This month's free AI use for everyone on OpenTree is used up. It starts again next month. Credits you buy work right away.`,
    };
  }

  const held = { ...month, reservations: paid ? reservations : { ...reservations, [requestId]: { usd: maxCostUsd, at: now } } };
  if (background) return { ok: true, month: held, user };

  const today = new Date(now).toISOString().slice(0, 10);
  const inWindow = now - user.minuteStart < 60_000;
  const minuteCount = inWindow ? user.minuteCount : 0;
  const dayCount = user.day === today ? user.dayCount : 0;
  if (minuteCount >= RATE_LIMITS.perMinute) {
    return {
      ok: false,
      code: 'rate_limited',
      message: 'Too many requests. Please wait a minute and try again.',
      retryAfterSeconds: Math.max(1, Math.ceil((user.minuteStart + 60_000 - now) / 1000)),
    };
  }
  if (!paid && dayCount >= RATE_LIMITS.perDay) {
    return { ok: false, code: 'rate_limited', message: `You have reached today's limit of ${RATE_LIMITS.perDay} AI requests. Try again tomorrow.`, retryAfterSeconds: 3600 };
  }

  return {
    ok: true,
    month: held,
    user: {
      ...user,
      minuteStart: inWindow ? user.minuteStart : now,
      minuteCount: minuteCount + 1,
      day: today,
      dayCount: dayCount + 1,
    },
  };
}

/** Release a reservation and record what the request actually cost. */
export function settle(input: {
  month: MonthUsage;
  user: UserUsage;
  requestId: string;
  costUsd: number;
  paidUsd?: number;
  inputTokens: number;
  outputTokens: number;
}): { month: MonthUsage; user: UserUsage } {
  const { month, user, requestId, costUsd, paidUsd = 0, inputTokens, outputTokens } = input;
  const reservations = { ...(month.reservations ?? {}) };
  delete reservations[requestId];
  const spent = costUsd + paidUsd > 0;
  return {
    month: {
      costUsd: month.costUsd + costUsd,
      requests: month.requests + (spent ? 1 : 0),
      inputTokens: month.inputTokens + inputTokens,
      outputTokens: month.outputTokens + outputTokens,
      reservations,
      ...(month.paidUsd || paidUsd ? { paidUsd: (month.paidUsd ?? 0) + paidUsd } : {}),
    },
    user: { ...user, costUsd: user.costUsd + costUsd + paidUsd, requests: user.requests + (spent ? 1 : 0) },
  };
}
