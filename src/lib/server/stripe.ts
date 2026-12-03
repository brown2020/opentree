import Stripe from 'stripe';
import type { CreditsDeps, StripeLike } from '@/lib/credits/handlers';
import { getCreditSettings } from '@/lib/credits/config';
import { firestoreCreditStore } from './creditStore';
import { verifyIdToken } from './aiServerDeps';

let stripeSingleton: Stripe | null = null;

/** Server Stripe client (BotMuseum src/lib/stripe/server.ts), or null when STRIPE_SECRET_KEY is unset. */
export function getStripe(): Stripe | null {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) return null;
  stripeSingleton ??= new Stripe(secretKey);
  return stripeSingleton;
}

export function paymentsConfigured(): boolean {
  return !!(process.env.STRIPE_SECRET_KEY && process.env.NEXT_PUBLIC_STRIPE_KEY);
}

export function serverCreditsDeps(): CreditsDeps {
  const settings = getCreditSettings();
  return {
    verifyToken: verifyIdToken,
    store: firestoreCreditStore(settings.freeCredits),
    stripe: getStripe() as unknown as StripeLike | null,
    publishableKey: process.env.NEXT_PUBLIC_STRIPE_KEY || null,
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || null,
    productName: process.env.NEXT_PUBLIC_STRIPE_PRODUCT_NAME || 'OpenTree AI credits',
    costs: settings.costs,
  };
}
