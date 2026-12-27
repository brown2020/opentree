import type { Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import type { UsageStore } from '@/lib/ai/assistant';
import type { CreditStore } from '@/lib/credits/payments';
import { RESEARCH_DEPTHS, type ResearcherConfig } from '@/lib/researcher/config';
import { seedTasks, sortTasks } from '@/lib/researcher/tasks';
import type { ResearchTask, RunRecord } from '@/lib/researcher/types';
import { buildFamilyIndex } from '@/lib/tree/familyIndex';
import { treeRole } from '@/lib/server/aiServerDeps';
import { activeRun, createRun, loadGenealogy, loadTreeData, requestStop, runRef } from './runStore';

const id = z.string().min(1).max(200).regex(/^[^/]+$/);
export const researchRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('start'), treeId: id, personId: id, depth: z.enum(['quick', 'standard', 'deep']),
    question: z.string().trim().max(500).optional(), continueFrom: id.optional(),
  }),
  z.object({ action: z.literal('stop'), treeId: id }),
  z.object({ action: z.literal('wake'), treeId: id }),
]);
export type ResearchRequest = z.infer<typeof researchRequestSchema>;

export interface ServiceDeps {
  db: Firestore;
  credits: CreditStore;
  usage: UsageStore;
  config: ResearcherConfig;
  dispatch(runId: string): Promise<void>;
  now?(): number;
}
interface Result { status: number; body: Record<string, unknown> }
const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}): Result => ({ status, body: { code, message, ...extra } });

/** Nobody has written to the run for this long although nobody holds it: its message got lost. */
const STALE_MS = 90_000;
/** Less than this left this month would end the run almost at once. */
const MIN_BUDGET_USD = 0.1;

export async function handleResearchRequest(uid: string, request: ResearchRequest, deps: ServiceDeps): Promise<Result> {
  const { db, now = Date.now } = deps;
  const role = await treeRole(request.treeId, uid, db);
  if (role !== 'owner' && role !== 'editor') return fail(403, 'forbidden', 'Only the owner and editors of a tree can research it.');
  if (request.action === 'start') return start(uid, request, deps);
  const run = await activeRun(db, request.treeId);
  if (!run) return { status: 200, body: { running: false } };
  const idle = run.leaseUntil < now() && run.beatAt < now() - STALE_MS;
  if (request.action === 'stop') {
    await requestStop(db, run.runId);
    // With no worker around to notice, one has to come and close the run.
    if (run.leaseUntil < now()) await deps.dispatch(run.runId);
  } else if (idle) await deps.dispatch(run.runId);
  return { status: 200, body: { running: true, runId: run.runId } };
}

async function start(uid: string, request: Extract<ResearchRequest, { action: 'start' }>, deps: ServiceDeps): Promise<Result> {
  const { db, credits, usage, config, now = Date.now } = deps;
  const depth = RESEARCH_DEPTHS.find((d) => d.id === request.depth)!;
  if (await activeRun(db, request.treeId)) return fail(409, 'running', 'The AI researcher is already working on this tree.');
  const left = config.monthlyBudgetUsd - await usage.monthSpent(now());
  if (left < MIN_BUDGET_USD) return fail(429, 'budget', 'OpenTree has reached its AI budget for this month. The free search still works.');

  const tree = await loadTreeData(db, request.treeId);
  if (!tree?.persons.some((p) => p.id === request.personId)) return fail(404, 'not_found', 'That person is no longer in the tree.');
  const genealogy = await loadGenealogy(db, request.treeId, tree.persons.filter((p) => !p.isLiving).map((p) => p.id));
  const seeds = seedTasks(buildFamilyIndex(tree.persons, tree.relationships), request.personId, genealogy, new Date(now()));
  const before = request.continueFrom ? ((await runRef(db, request.continueFrom).get()).data() as RunRecord | undefined) : undefined;
  const tasks = before?.treeId === request.treeId && before.status === 'finished' ? carryOver(before.tasks, seeds) : seeds;
  if (!tasks.some((t) => t.state === 'todo')) {
    return fail(422, 'nobody', before ? 'Everyone on this line has been researched. Start from someone else, or add what you know.' : 'Living people are never looked up, so research needs an ancestor who has died. Add one with a birth or death year.');
  }

  const runId = crypto.randomUUID();
  const key = `research-${runId}`;
  const paid = await credits.debit(uid, depth.credits, key);
  if (!paid.ok) return fail(402, 'credits', `This needs ${depth.credits} credits and you have ${paid.balance}.`, { balance: paid.balance });
  const startedAt = now();
  const run: RunRecord = {
    runId, treeId: request.treeId, userId: uid, startPersonId: request.personId, status: 'running',
    ...(request.question ? { question: request.question } : {}),
    budgetUsd: depth.credits / config.creditsPerUsd, spentUsd: 0, creditsLimit: depth.credits, creditsUsed: 0, creditsPerUsd: config.creditsPerUsd,
    tasks, counts: { tasksDone: 0, tasksLeft: tasks.length, searches: 0, pages: 0, documents: 0, rejected: 0 }, peopleAdded: 0,
    startedAt, beatAt: startedAt, lastSeq: startedAt, leaseId: null, leaseUntil: 0,
  };
  let created = false;
  try {
    created = await createRun(db, run);
  } finally {
    if (!created) await credits.settleDebit(uid, key, 0);
  }
  if (!created) return fail(409, 'running', 'The AI researcher is already working on this tree.');
  await deps.dispatch(runId);
  return { status: 200, body: { runId, balance: paid.balance } };
}

/** Pick up where an earlier run stopped, with anyone added to the tree since. */
export function carryOver(before: ResearchTask[], seeds: ResearchTask[]): ResearchTask[] {
  const clean = before.map((t): ResearchTask => {
    const task: ResearchTask = { ...t, state: t.state === 'doing' ? 'todo' : t.state };
    delete task.heldUsd;
    delete task.heldAttempt;
    return task;
  });
  const known = new Set(clean.map((t) => t.personId));
  const todo = sortTasks([...clean.filter((t) => t.state === 'todo'), ...seeds.filter((t) => !known.has(t.personId))]);
  return [...clean.filter((t) => t.state !== 'todo').slice(-70), ...todo].slice(0, 150);
}
