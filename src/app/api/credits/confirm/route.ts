import type { NextRequest } from 'next/server';
import { confirmPayment } from '@/lib/credits/handlers';
import { serverCreditsDeps } from '@/lib/server/stripe';
import { json, serverError } from '@/lib/server/routeJson';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/credits/confirm { paymentIntentId }: verify a payment with Stripe and add its credits once. */
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ status: 400, body: { code: 'bad_request', message: 'The request was not valid JSON.' } });
  }
  try {
    return json(await confirmPayment(request.headers.get('authorization'), body, serverCreditsDeps()));
  } catch (error) {
    return serverError(error, 'Payment confirmation');
  }
}
