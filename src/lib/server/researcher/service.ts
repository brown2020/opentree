import type { Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import type { UsageStore } from '@/lib/ai/assistant';
import type { CreditStore } from '@/lib/credits/payments';
import { ALLOWANCE_USED_UP, usableCredits } from '@/lib/credits/hold';
import { DEPTH_IDS, MIN_RESUME_CREDITS, RESEARCH_DEPTHS, type ResearcherConfig } from '@/lib/researcher/config';
import { MAX_TASKS, seedTasks, slimTask, sortTasks } from '@/lib/researcher/tasks';
import type { ResearchTask, RunRecord } from '@/lib/researcher/types';
import { buildFamilyIndex } from '@/lib/tree/familyIndex';
import { treeRole } from '@/lib/server/aiServerDeps';
import { activeRun, createRun, loadGenealogy, loadTreeData, requestStop, resumeRun, runRef, settleRun } from './runStore';

const id = z.string().min(1).max(200).regex(/^[^/]+$/);
export const researchRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('start'), treeId: id, personId: id, depth: z.enum(DEPTH_IDS),
    question: z.string().trim().max(500).optional(), continueFrom: id.optional(),
  }),
  z.object({ action: z.literal('stop'), treeId: id }),
  z.object({ action: z.literal('pause'), treeId: id }),
  z.object({ action: z.literal('resume'), treeId: id }),
  z.object({ action: z.literal('wake'), treeId: id }),
]);
export type ResearchRequest = z.infer<typeof researchRequestSchema>;

export interface ServiceDeps {
  db: Firestore;
  credits: CreditStore;
  usage: UsageStore;
  config: ResearcherConfig;
  dispatch(runId: string): Promise<void>;
  /** Ask Stripe whether anything this person paid was refunded or contested, before a long run on it. */
  checkPayments?(uid: string): Promise<void>;
  now?(): number;
}
interface Result { status: number; body: Record<string, unknown> }
const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}): Result => ({ status, body: { code, message, ...extra } });

/** Nobody has written to the run for this long although nobody holds it: its message got lost. */
const STALE_MS = 90_000;
/** Less than this left of the free monthly allowance would end a run almost at once. */
const MIN_BUDGET_USD = 0.1;
/** Runs this long are worth asking Stripe first whether the payment still stands. */
const LONG_RUN_CREDITS = 1000;

export async function handleResearchRequest(uid: string, request: ResearchRequest, deps: ServiceDeps): Promise<Result> {
  const { db, now = Date.now } = deps;
  const role = await treeRole(request.treeId, uid, db);
  if (role !== 'owner' && role !== 'editor') return fail(403, 'forbidden', 'Only the owner and editors of a tree can research it.');
  if (request.action === 'start') return start(uid, request, deps);
  const run = await activeRun(db, request.treeId);
  if (!run) return { status: 200, body: { running: false } };
  if (request.action === 'resume') return resume(uid, run, deps);
  if (run.status === 'paused') {
    if (request.action === 'stop') await requestStop(db, run.runId);
    return { status: 200, body: { running: false, runId: run.runId } };
  }
  const idle = run.leaseUntil < now() && run.beatAt < now() - STALE_MS;
  if (request.action === 'stop' || request.action === 'pause') {
    await requestStop(db, run.runId, request.action);
    // With no worker around to notice, one has to come and close the run.
    if (run.leaseUntil < now()) await deps.dispatch(run.runId);
  } else if (idle) await deps.dispatch(run.runId);
  return { status: 200, body: { running: true, runId: run.runId } };
}

async function start(uid: string, request: Extract<ResearchRequest, { action: 'start' }>, deps: ServiceDeps): Promise<Result> {
  const { db, credits, now = Date.now } = deps;
  const depth = RESEARCH_DEPTHS.find((d) => d.id === request.depth)!;
  const already = await activeRun(db, request.treeId);
  if (already) return already.status === 'paused' ? PAUSED : fail(409, 'running', 'The AI researcher is already working on this tree.');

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
  const held = await holdStretch(uid, depth.credits, key, deps);
  if (!held.ok) return held.failure;
  const startedAt = now();
  const run: RunRecord = {
    runId, treeId: request.treeId, userId: uid, startPersonId: request.personId, status: 'running',
    ...(request.question ? { question: request.question } : {}),
    ...held.stretch, spentUsd: 0, creditsLimit: depth.credits, creditsUsed: 0,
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
  return { status: 200, body: { runId, balance: held.balance } };
}

const PAUSED = fail(409, 'paused', 'Research on this tree is paused. Go on with it, or stop it first.');

/** Go on with a paused run, for as many of its credits as can be used now. */
async function resume(uid: string, run: RunRecord, deps: ServiceDeps): Promise<Result> {
  const { db, credits, usage, config, now = Date.now } = deps;
  if (run.status !== 'paused') return { status: 200, body: { running: true, runId: run.runId } };
  if (run.userId !== uid) return fail(403, 'not_yours', 'Only the person who started this research can go on with it, because it uses their credits. You can stop it and start your own.');
  await settleRun(credits, run);
  const [funds, spent] = await Promise.all([credits.funds(uid), usage.monthSpent(now())]);
  const usable = usableCredits(funds, config.monthlyBudgetUsd - spent, config.creditsPerUsd);
  // What was left of the limit, but never so little that it stops again at once.
  const wanted = Math.max(run.creditsLimit - run.creditsUsed, MIN_RESUME_CREDITS);
  const amount = usable >= MIN_RESUME_CREDITS ? Math.min(wanted, usable) : wanted;
  const key = `research-${run.runId}-${crypto.randomUUID().slice(0, 8)}`;
  const held = await holdStretch(uid, amount, key, deps);
  if (!held.ok) return held.failure;
  let resumed = false;
  try {
    resumed = await resumeRun(db, run.runId, { ...held.stretch, usedBefore: run.creditsUsed, creditsLimit: run.creditsUsed + amount }, now());
  } finally {
    if (!resumed) await credits.settleDebit(uid, key, 0);
  }
  if (resumed) await deps.dispatch(run.runId);
  return { status: 200, body: { running: resumed, runId: run.runId, ...(resumed ? { balance: held.balance } : {}) } };
}

type Stretch = Pick<RunRecord, 'budgetUsd' | 'creditsPerUsd' | 'holdKey' | 'paid'>;

/** Hold the credits for one stretch of research, bought ones wherever the free monthly allowance does not reach. */
async function holdStretch(uid: string, amount: number, key: string, { credits, usage, config, checkPayments, now = Date.now }: ServiceDeps): Promise<{ ok: true; balance: number; stretch: Stretch } | { ok: false; failure: Result }> {
  if (amount >= LONG_RUN_CREDITS) await checkPayments?.(uid).catch((e) => console.error('Checking payments failed', e instanceof Error ? e.message : e));
  const left = config.monthlyBudgetUsd - await usage.monthSpent(now());
  const usd = amount / config.creditsPerUsd;
  const debit = await credits.debit(uid, amount, key, { usd, maxCapped: left < MIN_BUDGET_USD ? 0 : Math.floor(left * config.creditsPerUsd), keep: true });
  if (!debit.ok) {
    const failure = debit.reason === 'credits'
      ? fail(402, 'credits', `This needs ${amount.toLocaleString('en-US')} credits and you have ${debit.balance.toLocaleString('en-US')}.`, { balance: debit.balance })
      : fail(429, 'budget', `${ALLOWANCE_USED_UP} The free search still works.`, { balance: debit.balance });
    return { ok: false, failure };
  }
  const { paid, paidUsd } = debit.held;
  return { ok: true, balance: debit.balance, stretch: { budgetUsd: usd, creditsPerUsd: config.creditsPerUsd, holdKey: key, ...(paid > 0 ? { paid: { credits: paid, usd: paidUsd, spentUsd: 0 } } : {}) } };
}

/** Pick up where an earlier run stopped, with anyone added to the tree since. */
export function carryOver(before: ResearchTask[], seeds: ResearchTask[]): ResearchTask[] {
  const clean = before.map((t): ResearchTask => {
    const task: ResearchTask = { ...t, state: t.state === 'doing' ? 'todo' : t.state };
    delete task.heldUsd;
    delete task.heldAttempt;
    delete task.fund;
    if (task.state !== 'todo') slimTask(task);
    return task;
  });
  const known = new Set(clean.map((t) => t.personId));
  const todo = sortTasks([...clean.filter((t) => t.state === 'todo'), ...seeds.filter((t) => !known.has(t.personId))]);
  return [...clean.filter((t) => t.state !== 'todo').slice(-MAX_TASKS / 2), ...todo].slice(0, MAX_TASKS);
}
