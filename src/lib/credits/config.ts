/**
 * Credit packs, free credits, and AI assistant costs. Client-safe: the
 * pricing page and the server read the same table. Packs, prices, and free
 * credits follow BotMuseum (brown2020/botmuseumai src/constants/limits.ts and
 * src/lib/profile/server-profile.ts) so Steve's apps price credits the same way:
 * about one cent per credit at the $9.99 tier.
 */

/** Pack prices in cents (BotMuseum PAYMENT_TIERS). */
export const PAYMENT_TIERS = {
  BASIC: 999,
  STANDARD: 1999,
  PREMIUM: 4999,
  ENTERPRISE: 9999,
} as const;

export const ALLOWED_PAYMENT_AMOUNTS: readonly number[] = Object.values(PAYMENT_TIERS);

/** Credits per pack (BotMuseum CREDITS_PER_TIER, except Top-Up: 2,000 rather than 1,500, so it is not worse value than Starter). */
export const CREDITS_PER_TIER: Record<number, number> = {
  [PAYMENT_TIERS.BASIC]: 1000,
  [PAYMENT_TIERS.STANDARD]: 2000,
  [PAYMENT_TIERS.PREMIUM]: 5000,
  [PAYMENT_TIERS.ENTERPRISE]: 10000,
};

/** Fallback for a non-tier amount: 1 cent = 0.1 credits (BotMuseum DEFAULT_CREDIT_RATE). */
export const DEFAULT_CREDIT_RATE = 10;

/** Credits every account starts with (BotMuseum INITIAL_FREE_CREDITS). */
export const DEFAULT_FREE_CREDITS = 1000;

export type CreditedMode = 'ask' | 'research' | 'story';

/**
 * Credits per AI assistant request. One request costs OpenTree about
 * 3–6 cents of model time, so these are roughly 2–4× cost at a cent per
 * credit. The server can override them with AI_CREDITS_ASK,
 * AI_CREDITS_RESEARCH, and AI_CREDITS_STORY.
 */
export const DEFAULT_CREDIT_COSTS: Record<CreditedMode, number> = {
  ask: 10,
  research: 15,
  story: 20,
};

/** BotMuseum's calculateCredits: the tier table, else the default rate. */
export function calculateCredits(amountInCents: number): number {
  const tier = CREDITS_PER_TIER[amountInCents];
  if (tier) return tier;
  return Math.floor(amountInCents / DEFAULT_CREDIT_RATE);
}

export function isAllowedAmount(amountInCents: number): boolean {
  return Number.isInteger(amountInCents) && ALLOWED_PAYMENT_AMOUNTS.includes(amountInCents);
}

export interface CreditPack {
  amountCents: number;
  credits: number;
  name: string;
  featured?: boolean;
}

/** Packs shown on the credits page, cheapest first. */
export const CREDIT_PACKS: CreditPack[] = [
  { amountCents: PAYMENT_TIERS.BASIC, credits: CREDITS_PER_TIER[PAYMENT_TIERS.BASIC], name: 'Starter' },
  { amountCents: PAYMENT_TIERS.STANDARD, credits: CREDITS_PER_TIER[PAYMENT_TIERS.STANDARD], name: 'Top-Up' },
  { amountCents: PAYMENT_TIERS.PREMIUM, credits: CREDITS_PER_TIER[PAYMENT_TIERS.PREMIUM], name: 'Researcher' },
  { amountCents: PAYMENT_TIERS.ENTERPRISE, credits: CREDITS_PER_TIER[PAYMENT_TIERS.ENTERPRISE], name: 'Credit Pack', featured: true },
];

export function formatUsd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

type Env = Record<string, string | undefined>;

function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Server-side credit settings (env overrides on top of the defaults above). */
export function getCreditSettings(env: Env = process.env): { freeCredits: number; costs: Record<CreditedMode, number> } {
  return {
    freeCredits: positiveInt(env.AI_FREE_CREDITS, DEFAULT_FREE_CREDITS),
    costs: {
      ask: positiveInt(env.AI_CREDITS_ASK, DEFAULT_CREDIT_COSTS.ask),
      research: positiveInt(env.AI_CREDITS_RESEARCH, DEFAULT_CREDIT_COSTS.research),
      story: positiveInt(env.AI_CREDITS_STORY, DEFAULT_CREDIT_COSTS.story),
    },
  };
}
