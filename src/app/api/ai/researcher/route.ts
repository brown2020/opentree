import type { NextRequest } from 'next/server';
import { refreshPayments } from '@/lib/credits/handlers';
import { getResearcherConfig, RESEARCH_DEPTHS } from '@/lib/researcher/config';
import { firestoreUsageStore, treeRole } from '@/lib/server/aiServerDeps';
import { firestoreCreditStore } from '@/lib/server/creditStore';
import { adminDb } from '@/lib/server/firebaseAdmin';
import { requireResearcher, withinRateLimit } from '@/lib/server/research/access';
import { handleResearchRequest, researchRequestSchema } from '@/lib/server/researcher/service';
import { forgetRuns } from '@/lib/server/researcher/runStore';
import { dispatchRun } from '@/lib/server/researcher/worker';
import { serverCreditsDeps } from '@/lib/server/stripe';
import { json, serverError } from '@/lib/server/routeJson';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const SIGN_IN = { status: 401, body: { code: 'unauthorized', message: 'Sign in with a verified email address to use the AI researcher.' } };
const SLOW_DOWN = { status: 429, body: { code: 'rate_limited', message: 'Too many requests. Wait a minute and try again.' } };

/** What a run costs and whether the researcher is available here. */
export async function GET(request: NextRequest) {
  const user = await requireResearcher(request);
  if (!user) return json(SIGN_IN);
  const config = getResearcherConfig();
  return json({ status: 200, body: { enabled: config.enabled, reason: config.reason, testModel: config.fakeModel, depths: RESEARCH_DEPTHS } });
}

/** Start, stop, pause, resume, or wake a run. The work itself happens in the queue consumer. */
export async function POST(request: NextRequest) {
  const user = await requireResearcher(request);
  if (!user) return json(SIGN_IN);
  if (!withinRateLimit(`ai-research:${user.uid}`, 30)) return json(SLOW_DOWN);
  const config = getResearcherConfig();
  if (!config.enabled) return json({ status: 503, body: { code: 'disabled', message: config.reason } });
  const parsed = researchRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ status: 400, body: { code: 'invalid', message: 'That request is not valid.' } });
  try {
    const db = adminDb();
    return json(await handleResearchRequest(user.uid, parsed.data, {
      db, config, usage: firestoreUsageStore(db), credits: firestoreCreditStore(db), dispatch: dispatchRun,
      checkPayments: (uid) => refreshPayments(uid, serverCreditsDeps(), { all: true }),
    }));
  } catch (error) {
    return serverError(error, 'AI research');
  }
}

/** The owner is about to delete the tree: forget its runs. */
export async function DELETE(request: NextRequest) {
  const user = await requireResearcher(request);
  if (!user) return json(SIGN_IN);
  if (!withinRateLimit(`ai-research:${user.uid}`, 30)) return json(SLOW_DOWN);
  const treeId = request.nextUrl.searchParams.get('treeId') ?? '';
  if (!/^[^/]{1,200}$/.test(treeId)) return json({ status: 400, body: { code: 'invalid', message: 'That request is not valid.' } });
  try {
    const db = adminDb();
    if ((await treeRole(treeId, user.uid, db)) !== 'owner') return json({ status: 403, body: { code: 'forbidden', message: 'Only the owner can delete a tree.' } });
    await forgetRuns(db, firestoreCreditStore(db), treeId);
    return json({ status: 200, body: { ok: true } });
  } catch (error) {
    return serverError(error, 'Forgetting AI research');
  }
}
