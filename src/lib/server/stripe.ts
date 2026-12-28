import Stripe from 'stripe';
import type { CreditsDeps, StripeLike } from '@/lib/credits/handlers';
import { getCreditSettings } from '@/lib/credits/config';
import { firestoreCreditStore } from './creditStore';
import { firestoreUsageStore, verifyIdToken } from './aiServerDeps';
import { adminDb } from './firebaseAdmin';
import { stopRunsOf } from './researcher/runStore';
import { stripeMode } from './stripeMode';
import { getResearcherConfig } from '@/lib/researcher/config';

let stripeSingleton: Stripe | null = null;

/**
 * Server Stripe client (BotMuseum src/lib/stripe/server.ts), or null when
 * STRIPE_SECRET_KEY is unset, or is a test key on the production site.
 * STRIPE_MOCK_URL points it at a stand-in for local tests, with test keys only.
 */
export function getStripe(): Stripe | null {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  const { live, misplaced } = stripeMode();
  if (!secretKey || misplaced) return null;
  const mock = !live && !process.env.VERCEL && process.env.STRIPE_MOCK_URL ? new URL(process.env.STRIPE_MOCK_URL) : null;
  stripeSingleton ??= new Stripe(secretKey, mock ? { host: mock.hostname, port: mock.port, protocol: 'http' } : undefined);
  return stripeSingleton;
}

export function paymentsConfigured(): boolean {
  return !!(getStripe() && process.env.NEXT_PUBLIC_STRIPE_KEY);
}

export function serverCreditsDeps(): CreditsDeps {
  const settings = getCreditSettings();
  const config = getResearcherConfig();
  return {
    verifyToken: verifyIdToken,
    store: firestoreCreditStore(),
    stripe: getStripe() as unknown as StripeLike | null,
    publishableKey: process.env.NEXT_PUBLIC_STRIPE_KEY || null,
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || null,
    productName: process.env.NEXT_PUBLIC_STRIPE_PRODUCT_NAME || 'OpenTree AI credits',
    costs: settings.costs,
    testMode: stripeMode().testCredits,
    allowance: { leftUsd: async () => config.monthlyBudgetUsd - await firestoreUsageStore().monthSpent(Date.now()), creditsPerUsd: config.creditsPerUsd },
    onReversed: (uid) => stopRunsOf(adminDb(), uid),
  };
}
