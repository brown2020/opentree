import type { NextRequest } from 'next/server';
import { handleStripeWebhook } from '@/lib/credits/handlers';
import { serverCreditsDeps } from '@/lib/server/stripe';
import { json, serverError } from '@/lib/server/routeJson';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/stripe/webhook: payments, refunds, and disputes (the events to
 * register for are in docs/PAYMENTS.md). The raw body is needed to check the Stripe signature, so it is read as text.
 */
export async function POST(request: NextRequest) {
  const raw = await request.text();
  try {
    return json(await handleStripeWebhook(raw, request.headers.get('stripe-signature'), serverCreditsDeps()));
  } catch (error) {
    return serverError(error, 'Stripe webhook');
  }
}
