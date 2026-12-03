import type { NextRequest } from 'next/server';
import { getCreditsSummary } from '@/lib/credits/handlers';
import { serverCreditsDeps } from '@/lib/server/stripe';
import { json, serverError } from '@/lib/server/routeJson';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/credits: the signed-in user's balance, packs, AI costs, and recent purchases. */
export async function GET(request: NextRequest) {
  try {
    return json(await getCreditsSummary(request.headers.get('authorization'), serverCreditsDeps()));
  } catch (error) {
    return serverError(error, 'Credits summary');
  }
}
