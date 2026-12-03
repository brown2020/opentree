import type { NextRequest } from 'next/server';
import { createPaymentIntent } from '@/lib/credits/handlers';
import { serverCreditsDeps } from '@/lib/server/stripe';
import { json, serverError } from '@/lib/server/routeJson';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/credits/payment-intent { amountCents, attemptId? }: start a Stripe payment for a credit pack. */
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ status: 400, body: { code: 'bad_request', message: 'The request was not valid JSON.' } });
  }
  try {
    return json(await createPaymentIntent(request.headers.get('authorization'), body, serverCreditsDeps()));
  } catch (error) {
    return serverError(error, 'Payment intent');
  }
}
