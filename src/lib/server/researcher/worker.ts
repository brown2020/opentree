import { after } from 'next/server';
import { send } from '@vercel/queue';
import { getResearcherConfig } from '@/lib/researcher/config';
import { getCreditSettings } from '@/lib/credits/config';
import { runSlice, type SliceDeps, type SliceResult } from '@/lib/researcher/run';
import { gatewayModel } from '@/lib/server/gatewayModel';
import { firestoreUsageStore } from '@/lib/server/aiServerDeps';
import { firestoreCreditStore } from '@/lib/server/creditStore';
import { adminDb } from '@/lib/server/firebaseAdmin';
import { firestoreRunStore } from './runStore';
import { createServerTools } from './tools';

export const RESEARCH_TOPIC = 'ai-research';

/** Work on a run for as long as one server call allows. */
export async function workOnRun(runId: string): Promise<SliceResult> {
  const config = getResearcherConfig();
  if (!config.enabled) throw new Error(config.reason ?? 'AI research is not configured');
  const db = adminDb();
  const deps: Omit<SliceDeps, 'researcher' | 'checker' | 'tools'> = {
    store: firestoreRunStore(db, firestoreCreditStore(getCreditSettings().freeCredits, db), runId),
    usage: firestoreUsageStore(db),
    capUsd: config.monthlyBudgetUsd,
  };
  const leaseId = crypto.randomUUID();
  if (config.fakeModel) {
    const { fakeChecker, fakeResearcher, fakeTools } = await import('./fake');
    const tools = fakeTools();
    return runSlice(leaseId, {
      ...deps, researcher: { id: config.researcherModel, model: fakeResearcher() }, checker: { id: config.checkerModel, model: fakeChecker() }, tools: () => tools,
    });
  }
  return runSlice(leaseId, {
    ...deps, researcher: gatewayModel(config.researcherModel), checker: gatewayModel(config.checkerModel), tools: (meter) => createServerTools(config, meter),
  });
}

/**
 * Have a worker pick up a run. On Vercel that is a queue message, so the work
 * belongs to no page and no request. Elsewhere this server process does it.
 */
export async function dispatchRun(runId: string): Promise<void> {
  if (!process.env.VERCEL) {
    void loop(runId);
    return;
  }
  try {
    await send(RESEARCH_TOPIC, { runId });
  } catch (error) {
    // Without the queue the run still moves on, one slice each time someone has the tree open.
    console.error('Queueing research failed', error instanceof Error ? error.message : error);
    after(() => workOnRun(runId).then(() => undefined, (e) => console.error('Research slice failed', e instanceof Error ? e.message : e)));
  }
}

async function loop(runId: string): Promise<void> {
  try {
    while ((await workOnRun(runId)) === 'more');
  } catch (error) {
    console.error('Research failed', error instanceof Error ? error.message : error);
  }
}
