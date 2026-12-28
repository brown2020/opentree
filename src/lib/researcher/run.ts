import type { Person, Relationship } from '@/lib/types';
import type { PersonGenealogy } from '@/lib/types/genealogy';
import type { UsageStore } from '@/lib/ai/assistant';
import { makeNameScrubber } from '@/lib/ai/context';
import type { StepWrite } from '@/lib/research/engine';
import { buildFamilyIndex, type FamilyIndex } from '@/lib/tree/familyIndex';
import { isTreatedAsLiving } from '@/lib/utils/personPrivacy';
import { runTask, type NamedModel, type ResearchTools } from './agent';
import { buildBrief } from './brief';
import { checkFinding } from './check';
import { assessProposal, findingLife, findingLine, findingName, findingStep, type AssessContext, type Proposal, type StepSource } from './findings';
import { createMeter, type Meter } from './meter';
import { nextTask, queueTask, rankOf, retryTask, slimTask, taskFor } from './tasks';
import type { AiEntry, Finding, Grade, ReadSource, ResearchTask, RunReason, RunRecord } from './types';

/**
 * Runs research in slices on the server. Each slice works for a few minutes
 * and hands over to the next, so a run outlives any single server call and
 * does not need the page to stay open.
 */

export interface TreeData { persons: Person[]; relationships: Relationship[] }

export interface RunStore {
  /** Take the run for this worker. `busy` when another one has it, null when there is nothing to do. */
  claim(leaseId: string, leaseMs: number): Promise<RunRecord | 'busy' | null>;
  /** Save progress and the public view of it. Returns whether the user asked to stop or pause. False `held` means another worker took over. */
  save(run: RunRecord, lanes: Lane[]): Promise<{ held: boolean; stop: boolean; pause?: boolean }>;
  loadTree(): Promise<TreeData | null>;
  /** People research added before, and leads the user turned down. */
  loadHistory(): Promise<{ added: Set<string>; dismissed: Set<string>; leads: Set<string> }>;
  genealogy(ids: string[]): Promise<Map<string, PersonGenealogy>>;
  /** The family of one person as saved now, to notice what the user changed meanwhile. */
  refresh(personId: string): Promise<TreeData>;
  canEdit(): Promise<boolean>;
  /** Write tree changes and their journal entry together. Null when the tree changed so that they no longer apply. */
  commit(step: StepWrite, sources: StepSource[], entry: AiEntry, added: Set<string>): Promise<{ entry: AiEntry; created: Person[]; relationships: Relationship[] } | null>;
  journal(entry: AiEntry): Promise<void>;
  /** Close the run, or leave it paused, and give back unused credits. */
  finish(run: RunRecord): Promise<void>;
}

export interface Lane { personId: string; name: string; doing: string }

export interface SliceDeps {
  store: RunStore;
  usage: UsageStore;
  capUsd: number;
  researcher: NamedModel;
  checker: NamedModel;
  tools(meter: Meter): ResearchTools;
  now?(): number;
  /** Stop starting people after this long, and stop everything after `hardMs`. */
  softMs?: number;
  hardMs?: number;
  lanes?: number;
  /** The longest one person may take. */
  taskMs?: number;
  taskCapUsd?: number;
}

export type SliceResult = 'none' | 'busy' | 'more' | 'finished' | 'paused';

export const TASK_CAP_USD = 0.3;
const MIN_TASK_USD = 0.06;
/** A little over the cap can be spent by the call that crosses it. */
const HOLD_FACTOR = 1.3;
const LEASE_MS = 330_000;
const TASK_MS = 235_000;

export async function runSlice(leaseId: string, deps: SliceDeps): Promise<SliceResult> {
  const { store, usage, now = Date.now, softMs = 170_000, hardMs = 270_000, lanes = 3, taskMs = TASK_MS, taskCapUsd = TASK_CAP_USD } = deps;
  const claimed = await store.claim(leaseId, LEASE_MS);
  if (claimed === null) return 'none';
  if (claimed === 'busy') return 'busy';
  const run = claimed;
  const began = now();
  const abort = new AbortController();
  const hardStop = setTimeout(() => abort.abort(new Error('Out of time')), hardMs);
  const doing = new Map<string, Lane>();
  let stopReason: RunReason | null = run.status === 'stopping' ? 'stopped' : run.status === 'pausing' ? 'paused' : null;
  let lost = false;
  let saving: Promise<void> = Promise.resolve();
  let lastSave = 0;

  const save = (force = false) => {
    if (lost || (!force && now() - lastSave < 3000)) return saving;
    lastSave = now();
    run.beatAt = now();
    run.creditsUsed = (run.usedBefore ?? 0) + usedCredits(run).credits;
    saving = saving.catch(() => undefined).then(async () => {
      if (lost) return;
      const { held, stop, pause } = await store.save(run, [...doing.values()]);
      if (!held) { lost = true; abort.abort(new Error('Another worker took over')); }
      else if (stop && (!stopReason || stopReason === 'paused')) { stopReason = 'stopped'; abort.abort(new Error('Stopped')); }
      // Pausing starts nobody new, and lets the people in progress finish.
      else if (pause) stopReason ??= 'paused';
    });
    return saving;
  };
  const nextSeq = () => (run.lastSeq = Math.max(now(), run.lastSeq + 1));
  const heartbeat = setInterval(() => void save(true).catch(() => undefined), 10_000);

  try {
    // A previous worker died: what it was spending is unknown, so it counts in full.
    for (const task of run.tasks.filter((t) => t.state === 'doing')) {
      await charge(task, task.heldUsd ?? 0, 0, 0).catch(() => undefined);
      task.heldUsd = undefined;
      task.heldAttempt = undefined;
      task.fund = undefined;
      retryTask(task, task.angle ?? 'Begin again; the last attempt was cut off.', []);
    }

    if (!(await store.canEdit())) return await finish('access', 'Research stopped because the person who started it can no longer edit this tree.');
    const tree = await store.loadTree();
    if (!tree) return await finish('access', 'This tree no longer exists.');
    const history = await store.loadHistory();
    const state = createTreeState(tree);
    const genealogy = new Map<string, PersonGenealogy>();
    let chain: Promise<unknown> = Promise.resolve();
    const exclusive = <T,>(work: () => Promise<T>): Promise<T> => {
      const next = chain.then(work, work);
      chain = next.catch(() => undefined);
      return next;
    };

    const propose = async (task: ResearchTask, proposal: Proposal, sources: Map<string, ReadSource>, refs: Map<string, string>, known: string[], meter: Meter): Promise<string> => {
      const context = (): AssessContext => ({
        index: state.index(), refs, sources, gen: task.gen, dismissed: history.dismissed, now: new Date(now()),
        removed: new Set([...history.added].filter((id) => !state.index().byId.has(id))),
      });
      const first = assessProposal(proposal, context());
      if (!first.ok) { run.counts.rejected++; return `Not accepted. ${first.message}`; }
      const check = await checkFinding({ finding: first.finding, sources: first.sources, treeText: known.join('\n'), subjectRef: proposal.about, cap: first.cap, checker: deps.checker, meter, signal: abort.signal });
      if (check.grade === 'rejected') { run.counts.rejected++; return `Not accepted. The independent reader disagrees: ${check.explanation}`; }

      return exclusive(async () => {
        // The tree may have changed while this was being checked.
        state.replaceFamily(first.finding.subjectId, await store.refresh(first.finding.subjectId));
        const again = assessProposal(proposal, context());
        if (!again.ok) { run.counts.rejected++; return `Not accepted. ${again.message}`; }
        const conflicts = [...new Set([...again.finding.conflicts, ...check.conflicts])];
        const judged = check.grade as Grade;
        const grade: Grade = conflicts.length > 0 && judged === 'confirmed' ? 'probable' : judged;
        const finding: Finding = { ...again.finding, facts: check.facts, conflicts, grade, check: check.explanation, ...(check.remarks.length ? { remarks: check.remarks } : {}), ...(check.needs && grade !== 'confirmed' ? { needs: check.needs } : {}) };
        const placement = again.placement;
        const base = { runId: run.runId, seq: nextSeq(), userId: run.userId };
        if (grade !== 'confirmed') {
          if (!history.leads.has(finding.id)) {
            history.leads.add(finding.id);
            await store.journal({ ...base, k: 'step', lead: finding, placement });
          }
          return `Kept apart as a ${grade} lead, not added to the tree. ${check.explanation}${check.needs ? ` What would settle it: ${check.needs}` : ''}${conflicts.length ? ` Conflicts: ${conflicts.join(' ')}` : ''}`;
        }
        const { step, sources: cited } = findingStep(finding, placement, base);
        const entry: AiEntry = { ...step.entry, finding, placement, ...(history.leads.has(finding.id) ? { resolved: [{ id: finding.id, accepted: true }] } : {}) };
        const saved = await store.commit(step, cited, entry, history.added);
        if (!saved) { run.counts.rejected++; return 'Not saved: someone changed this part of the tree meanwhile. Leave it as it is.'; }
        state.merge({ persons: saved.created, relationships: saved.relationships });
        for (const a of saved.entry.adds ?? []) history.added.add(a.id);
        run.peopleAdded += saved.entry.adds?.length ?? 0;
        const personId = placement.existingId ?? placement.newId!;
        let ref = [...refs].find(([, id]) => id === personId)?.[0];
        if (!ref) { ref = `T${refs.size + 1}`; refs.set(ref, personId); known.push(`${ref} added just now: ${findingName(finding)} ${findingLife(finding)}, ${finding.relation} of ${finding.subjectName}`); }
        const person = state.index().byId.get(personId);
        if (person && finding.relation) {
          const gen = task.gen + (finding.relation === 'child' ? -1 : finding.relation === 'spouse' ? 0 : 1);
          queueTask(run.tasks, taskFor(person, gen, rankOf(finding.relation, task.rank)));
        }
        void save();
        return finding.relation
          ? `Confirmed and saved. ${findingName(finding)} is now ${ref} in the tree${placement.existingId ? ' (they were already there; the new details were added)' : ''}. They will be researched in their own right.`
          : `Confirmed and saved: ${findingLine(finding)}.`;
      });
    };

    const work = async (task: ResearchTask, capUsd: number) => {
      const meter = createMeter();
      const lane: Lane = { personId: task.personId, name: task.name, doing: 'Getting started' };
      doing.set(task.id, lane);
      const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(taskMs)]);
      try {
        const ix = state.index();
        const near = neighbours(ix, task.personId).filter((id) => !genealogy.has(id));
        for (const [id, g] of await store.genealogy(near)) genealogy.set(id, g);
        const brief = buildBrief({ index: ix, subjectId: task.personId, genealogy, now: new Date(now()) });
        if (!brief) { task.state = 'done'; return; }
        const known = [brief.text];
        const scrub = makeNameScrubber(state.data().persons.filter((p) => isTreatedAsLiving(p, new Date(now()))));
        const outcome = await runTask({
          task, brief, question: run.question ? scrub(run.question) : undefined, researcher: deps.researcher, tools: deps.tools(meter), meter, counts: run.counts, capUsd, signal, userTag: run.userId,
          report: (text) => { lane.doing = text; void save(); },
          propose: (proposal, sources, refs) => propose(task, proposal, sources, refs, known, meter),
        });
        task.summary = outcome.summary.slice(0, 700);
        retryTask(task, outcome.tryNext, outcome.tried);
        // "Stuck" means what the family would mean by it: this line goes no further back yet.
        if (task.state === 'done' && !state.index().parents.get(task.personId)?.length) task.state = 'stalled';
        await store.journal({ k: 'step', runId: run.runId, seq: nextSeq(), userId: run.userId, note: { personId: task.personId, name: task.name, text: task.summary, stalled: (task.state as string) === 'stalled' } });
      } catch (error) {
        if (lost) return;
        if (stopReason === 'stopped' || abort.signal.aborted) { task.state = 'todo'; return; }
        const fatal = providerProblem(error);
        if (fatal) { task.state = 'todo'; stopReason ??= 'error'; run.message = fatal; return; }
        console.error('Research task failed', error instanceof Error ? error.message : error);
        retryTask(task, task.attempt < 1 ? 'The last attempt was cut short. Go straight for the most promising sources.' : undefined, []);
      } finally {
        doing.delete(task.id);
        if (!lost) {
          await charge(task, meter.usd(), meter.inputTokens(), meter.outputTokens()).catch((e) => console.error('Settling research cost failed', e));
          task.heldUsd = undefined;
          task.heldAttempt = undefined;
          task.fund = undefined;
          if (task.state === 'done' || task.state === 'stalled') slimTask(task);
          await save(true).catch(() => undefined);
        }
      }
    };

    const active = new Set<Promise<void>>();
    const held = (fund: Fund) => run.tasks.reduce((sum, t) => sum + (t.state === 'doing' && (t.fund ?? 'capped') === fund ? t.heldUsd ?? 0 : 0), 0);
    const room = (fund: Fund) => {
      const { paid } = run;
      const left = fund === 'paid' ? (paid ? paid.usd - paid.spentUsd : 0) : run.budgetUsd - run.spentUsd - (paid ? paid.usd - paid.spentUsd : 0);
      return Math.min(taskCapUsd, (left - held(fund)) / HOLD_FACTOR);
    };
    let monthUsedUp = false;
    await save(true);
    for (;;) {
      while (!stopReason && !lost && !abort.signal.aborted && active.size < lanes && now() - began < softMs) {
        const task = nextTask(run.tasks);
        if (!task) break;
        // Free credits go first, while the site's monthly allowance lasts. Bought ones do not depend on it.
        const fund: Fund = !monthUsedUp && room('capped') >= MIN_TASK_USD ? 'capped' : 'paid';
        const cap = room(fund);
        if (cap < MIN_TASK_USD) { if (active.size === 0) stopReason = monthUsedUp ? 'month' : 'budget'; break; }
        Object.assign(task, { state: 'doing', heldUsd: cap * HOLD_FACTOR, heldAttempt: task.attempt, fund });
        if (fund === 'capped') {
          const ok = await usage.reserve({ uid: run.userId, requestId: requestId(run, task), maxCostUsd: task.heldUsd!, capUsd: deps.capUsd, now: now(), background: true });
          if (!ok.ok) {
            Object.assign(task, { state: 'todo', heldUsd: undefined, heldAttempt: undefined, fund: undefined });
            monthUsedUp = true;
            continue;
          }
        }
        const job: Promise<void> = work(task, cap).finally(() => active.delete(job));
        active.add(job);
      }
      if (active.size === 0) break;
      await Promise.race(active);
    }
    await saving.catch(() => undefined);
    if (lost) return 'none';
    if (!nextTask(run.tasks) && (!stopReason || stopReason === 'paused')) return await finish('done', MESSAGES.done);
    if (stopReason) return await finish(stopReason, run.message ?? MESSAGES[stopReason]);
    run.leaseId = null;
    run.leaseUntil = 0;
    await store.save(run, []);
    return 'more';
  } finally {
    clearTimeout(hardStop);
    clearInterval(heartbeat);
  }

  /** Count what one person's research cost, against whoever pays for it. */
  async function charge(task: ResearchTask, costUsd: number, inputTokens: number, outputTokens: number): Promise<void> {
    run.spentUsd += costUsd;
    const paid = task.fund === 'paid' && run.paid;
    if (paid) paid.spentUsd += costUsd;
    await usage.settle({ uid: run.userId, requestId: requestId(run, task), ...(paid ? { costUsd: 0, paidUsd: costUsd } : { costUsd }), inputTokens, outputTokens, now: now() });
  }

  async function finish(reason: RunReason, message: string): Promise<SliceResult> {
    run.status = reason === 'paused' ? 'paused' : 'finished';
    run.reason = reason;
    run.message = message;
    run.beatAt = now();
    run.creditsUsed = (run.usedBefore ?? 0) + usedCredits(run).credits;
    await store.finish(run);
    return run.status === 'paused' ? 'paused' : 'finished';
  }
}

type Fund = 'capped' | 'paid';

/** What the current stretch has used: all credits, and the bought ones among them with what they cost. */
export function usedCredits(run: Pick<RunRecord, 'creditsLimit' | 'usedBefore' | 'spentUsd' | 'creditsPerUsd' | 'paid'>): { credits: number; paid: { credits: number; usd: number } } {
  const toCredits = (usd: number) => Math.ceil(usd * run.creditsPerUsd - 1e-6);
  const paid = run.paid ? { credits: Math.min(run.paid.credits, toCredits(run.paid.spentUsd)), usd: run.paid.spentUsd } : { credits: 0, usd: 0 };
  return { credits: Math.min(run.creditsLimit - (run.usedBefore ?? 0), toCredits(run.spentUsd)), paid };
}

const MESSAGES: Record<RunReason, string> = {
  paused: 'Paused. Everything found so far is saved, and unused credits are back in your balance.',
  done: 'Every line that can be followed for now has been followed.',
  budget: 'Reached the credits set for this research. There is more to look for.',
  stopped: 'Stopped. Everything found so far is saved.',
  month: 'This month’s free AI use for everyone on OpenTree is used up. Research can go on next month, or right away with credits you buy.',
  error: 'The AI service had a problem. Everything found so far is saved.',
  access: 'Research stopped because this tree can no longer be edited.',
};

const requestId = (run: RunRecord, task: ResearchTask, attempt = task.heldAttempt ?? task.attempt) => `research-${run.runId}-${task.id}-${attempt}`.replace(/[^\w-]/g, '_').slice(0, 300);

/** Problems that would fail every task the same way, so there is no point going on. */
function providerProblem(error: unknown): string | null {
  const e = error as { statusCode?: number; message?: string; lastError?: { statusCode?: number; message?: string } };
  const status = e.statusCode ?? e.lastError?.statusCode;
  if (status === 402 || /insufficient|budget|quota/i.test(`${e.message} ${e.lastError?.message}`)) return 'The AI provider account for this site is out of funds. Everything found so far is saved.';
  if (status === 401 || status === 403) return 'The AI researcher is not set up correctly on this server. Everything found so far is saved.';
  return null;
}

const neighbours = (ix: FamilyIndex, id: string) => {
  const parents = (ix.parents.get(id) ?? []).map((p) => p.id);
  return [...new Set([id, ...parents, ...parents.flatMap((p) => [...(ix.parents.get(p) ?? []).map((g) => g.id), ...(ix.children.get(p) ?? [])]), ...(ix.spouses.get(id) ?? []), ...(ix.children.get(id) ?? [])])];
};

/** The tree in this worker's memory, indexed on demand. */
function createTreeState(initial: TreeData) {
  const persons = new Map(initial.persons.map((p) => [p.id, p]));
  const relationships = new Map(initial.relationships.map((r) => [r.id, r]));
  let index: FamilyIndex | null = null;
  return {
    index: () => (index ??= buildFamilyIndex([...persons.values()], [...relationships.values()])),
    data: () => ({ persons: [...persons.values()], relationships: [...relationships.values()] }),
    merge(more: TreeData) {
      for (const p of more.persons) persons.set(p.id, p);
      for (const r of more.relationships) relationships.set(r.id, r);
      index = null;
    },
    /** What is saved now for one person's family, including anything deleted since it was loaded. */
    replaceFamily(id: string, now: TreeData) {
      const present = new Set(now.persons.map((p) => p.id));
      for (const [relId, r] of relationships) {
        if (r.person1Id !== id && r.person2Id !== id) continue;
        relationships.delete(relId);
      }
      if (!present.has(id)) persons.delete(id);
      this.merge(now);
    },
  };
}
