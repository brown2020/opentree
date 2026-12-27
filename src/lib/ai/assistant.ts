import { generateText, Output, type LanguageModel } from 'ai';
import { z } from 'zod';
import type { AiConfig } from './config';
import type { CreditStore } from '@/lib/credits/payments';
import type { CreditedMode } from '@/lib/credits/config';
import { fromFamilySearch } from './withheld';
import { buildAiContext, type AiContext, type AiContextInput } from './context';
import { estimateCostUsd, estimateTokens, type ReserveResult } from './budget';
import { reportedCost } from '@/lib/researcher/meter';
import { checkGrounding, filterCitations } from './grounding';
import {
  askSchema,
  buildPrompt,
  MAX_DRAFT_CHARS,
  MAX_OUTPUT_TOKENS,
  MAX_QUESTION_CHARS,
  researchSchema,
  storySchema,
  type AssistantMode,
} from './prompts';

export const assistantRequestSchema = z.object({
  treeId: z.string().min(1).max(128),
  personId: z.string().min(1).max(128),
  mode: z.enum(['ask', 'research', 'story']),
  question: z.string().max(MAX_QUESTION_CHARS).optional(),
  draft: z.string().max(MAX_DRAFT_CHARS).optional(),
});
export type AssistantRequest = z.infer<typeof assistantRequestSchema>;

export interface UsageStore {
  reserve(input: { uid: string; requestId: string; maxCostUsd: number; capUsd: number; now: number; background?: boolean }): Promise<ReserveResult>;
  settle(input: { uid: string; requestId: string; costUsd: number; inputTokens: number; outputTokens: number; now: number }): Promise<{ monthSpentUsd: number }>;
  monthSpent(now: number): Promise<number>;
}

export interface AssistantDeps {
  config: AiConfig;
  verifyToken(token: string): Promise<{ uid: string; emailVerified: boolean }>;
  /** The caller's role on the tree, or null if they have no access. */
  getRole(treeId: string, uid: string): Promise<'owner' | 'editor' | 'viewer' | null>;
  /** Everything needed to build the context, loaded server-side; null if the person is not in the tree. */
  loadData(treeId: string, personId: string): Promise<AiContextInput | null>;
  usage: UsageStore;
  /** Per-user credits; each request costs `costs[mode]`. Omit to run without credits (tests, local tools). */
  credits?: { store: CreditStore; costs: Record<CreditedMode, number> };
  /** Defaults to the configured gateway model string. */
  modelFor?(mode: AssistantMode, context: AiContext): LanguageModel | Promise<LanguageModel>;
  now?(): number;
  newRequestId?(): string;
  timeoutMs?: number;
}

export interface CitedItem {
  id: string;
  kind: 'fact' | 'source' | 'note' | 'person';
  text: string;
  personIds?: string[];
  grade?: string;
}

export interface AssistantSuccess {
  mode: AssistantMode;
  result: unknown;
  cited: Record<string, CitedItem>;
  /** Text the grounding check could not match to the tree data, by section. */
  warnings: { where: string; unverified: string[]; unknownIds: string[] }[];
  livingWithheld: number;
  model: string;
  usage: { costUsd: number; monthSpentUsd: number; capUsd: number };
  /** Credits taken for this request and the balance after it. */
  credits?: { charged: number; balance: number };
}

export type AssistantResponse =
  | { status: 200; body: AssistantSuccess }
  | { status: number; body: { code: string; message: string; retryAfterSeconds?: number; balance?: number; cost?: number } };

const fail = (status: number, code: string, message: string, retryAfterSeconds?: number, extra: { balance?: number; cost?: number } = {}): AssistantResponse => ({
  status,
  body: { code, message, ...(retryAfterSeconds ? { retryAfterSeconds } : {}), ...extra },
});

const SCHEMAS = { ask: askSchema, research: researchSchema, story: storySchema } as const;

/**
 * One assistant request, end to end: authenticate, authorize (owner or
 * editor), load and redact the tree data, hold budget, call the model, check
 * the answer against the data, and record the cost. Framework-free so it can
 * be tested with a mock model and an in-memory usage store.
 */
export async function runAssistant(authorization: string | null, rawBody: unknown, deps: AssistantDeps): Promise<AssistantResponse> {
  const { config } = deps;
  if (!config.enabled) return fail(503, 'disabled', config.reason ?? 'The AI assistant is not available.');

  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return fail(401, 'unauthenticated', 'Sign in to use the AI assistant.');
  let user: { uid: string; emailVerified: boolean };
  try {
    user = await deps.verifyToken(token);
  } catch {
    return fail(401, 'invalid_token', 'Your session has expired. Refresh the page and try again.');
  }
  if (!user.emailVerified) return fail(403, 'email_unverified', 'Verify your email address to use the AI assistant.');

  const parsed = assistantRequestSchema.safeParse(rawBody);
  if (!parsed.success) return fail(400, 'bad_request', 'The request was not valid.');
  const req = parsed.data;
  if (req.mode === 'ask' && !req.question?.trim()) return fail(400, 'bad_request', 'Type a question first.');

  const role = await deps.getRole(req.treeId, user.uid);
  if (role !== 'owner' && role !== 'editor') {
    return fail(403, 'forbidden', 'Only the tree owner and editors can use the AI assistant on this tree.');
  }

  const data = await deps.loadData(req.treeId, req.personId);
  if (!data) return fail(404, 'not_found', 'That person was not found in this tree.');
  const focus = data.persons.find((p) => p.id === req.personId);
  if (focus && fromFamilySearch(focus, data.genealogy.get(focus.id))) {
    return fail(400, 'familysearch', 'Some of what the tree knows about this person came from FamilySearch, whose terms do not allow it to be used with AI.');
  }
  const now = deps.now?.() ?? Date.now();
  const context = buildAiContext({ ...data, now: new Date(now) });
  if (context.focus.living) {
    return fail(400, 'living_person', 'This person may be living, so their details are never sent to the AI assistant.');
  }

  const { system, prompt } = buildPrompt(req.mode, context, req);
  const inputEstimate = Math.ceil(estimateTokens(system + prompt) * 1.15);
  const maxOutput = MAX_OUTPUT_TOKENS[req.mode];
  const maxCostUsd = estimateCostUsd(config.model, inputEstimate, maxOutput);
  const requestId = deps.newRequestId?.() ?? `${now}-${Math.random().toString(36).slice(2, 10)}`;

  let charged: { charged: number; balance: number } | undefined;
  if (deps.credits) {
    const cost = deps.credits.costs[req.mode];
    const debit = await deps.credits.store.debit(user.uid, cost, requestId);
    if (!debit.ok) {
      return fail(402, 'insufficient_credits', `This request needs ${cost} credits and you have ${debit.balance}. Buy more credits to keep using the assistant.`, undefined, { balance: debit.balance, cost });
    }
    charged = { charged: cost, balance: debit.balance };
  }
  const refundCredits = async () => {
    if (deps.credits && charged) await deps.credits.store.refund(user.uid, requestId).catch(() => undefined);
  };

  const held = await deps.usage.reserve({ uid: user.uid, requestId, maxCostUsd, capUsd: config.monthlyBudgetUsd, now });
  if (!held.ok) {
    await refundCredits();
    return fail(429, held.code, held.message, held.retryAfterSeconds);
  }

  let costUsd = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  try {
    const model = deps.modelFor ? await deps.modelFor(req.mode, context) : config.model;
    const result = await generateText({
      model,
      system,
      prompt,
      output: Output.object({ schema: SCHEMAS[req.mode] }),
      maxOutputTokens: maxOutput,
      abortSignal: AbortSignal.timeout(deps.timeoutMs ?? 55_000),
      providerOptions: { gateway: { user: user.uid, tags: ['opentree-assistant', req.mode] } },
    });
    inputTokens = result.usage.inputTokens ?? inputEstimate;
    outputTokens = result.usage.outputTokens ?? maxOutput;
    costUsd = reportedCost(result.providerMetadata) ?? estimateCostUsd(config.model, inputTokens, outputTokens);
    const { monthSpentUsd } = await deps.usage.settle({ uid: user.uid, requestId, costUsd, inputTokens, outputTokens, now });
    const { output, warnings } = postProcess(req.mode, result.output, context, req.draft);
    return {
      status: 200,
      body: {
        mode: req.mode,
        result: output,
        cited: citedItems(output, context),
        warnings,
        livingWithheld: context.livingCount,
        model: config.model,
        usage: { costUsd, monthSpentUsd, capUsd: config.monthlyBudgetUsd },
        ...(charged ? { credits: charged } : {}),
      },
    };
  } catch (error) {
    const usage = (error as { usage?: { inputTokens?: number; outputTokens?: number } }).usage;
    if (usage?.inputTokens || usage?.outputTokens) {
      inputTokens = usage.inputTokens ?? 0;
      outputTokens = usage.outputTokens ?? 0;
      costUsd = estimateCostUsd(config.model, inputTokens, outputTokens);
    } else if (isTimeout(error)) {
      // The provider may have billed a partial generation; assume the worst.
      costUsd = maxCostUsd;
    }
    await deps.usage.settle({ uid: user.uid, requestId, costUsd, inputTokens, outputTokens, now }).catch(() => undefined);
    // The user gets nothing from a failed request, so they keep their credits even when the provider billed us.
    await refundCredits();
    return mapError(error);
  }
}

function isTimeout(error: unknown): boolean {
  const name = (error as { name?: string })?.name;
  return name === 'TimeoutError' || name === 'AbortError';
}

export function mapError(error: unknown): AssistantResponse {
  if (isTimeout(error)) return fail(504, 'timeout', 'The AI model took too long to answer. Try again, or ask a narrower question.');
  const status = (error as { statusCode?: number })?.statusCode;
  const name = (error as { name?: string })?.name ?? '';
  if (status === 402 || /budget|credit|insufficient/i.test(String((error as Error)?.message))) {
    return fail(503, 'provider_budget', 'The AI provider budget for this site has been reached. Please try again later.');
  }
  if (status === 429) return fail(429, 'provider_rate_limited', 'The AI provider is busy. Please wait a minute and try again.', 60);
  if (status === 401 || status === 403) return fail(503, 'provider_auth', 'The AI assistant is misconfigured on this server. The site owner has been told how to fix it in the docs.');
  if (name.includes('NoObjectGenerated') || name.includes('TypeValidation') || name.includes('JSONParse')) {
    return fail(502, 'bad_output', 'The AI model returned an answer OpenTree could not read. Please try again.');
  }
  return fail(502, 'ai_error', 'Something went wrong talking to the AI model. Please try again.');
}

type AnyOutput = Record<string, unknown>;

/** Drop unknown citations and flag anything the grounding check cannot match to the tree data. */
export function postProcess(mode: AssistantMode, raw: unknown, context: AiContext, draft?: string): { output: AnyOutput; warnings: AssistantSuccess['warnings'] } {
  const warnings: AssistantSuccess['warnings'] = [];
  const check = (where: string, text: string) => {
    const report = checkGrounding(text, context, draft ?? '');
    if (report.unverified.length || report.unknownIds.length) warnings.push({ where, ...report });
  };
  const out = structuredClone(raw) as AnyOutput;
  const fix = (o: { citations?: string[] }) => {
    if (Array.isArray(o.citations)) o.citations = filterCitations(o.citations, context);
  };
  if (mode === 'ask') {
    fix(out as { citations?: string[] });
    check('Answer', String(out.answer ?? ''));
  } else if (mode === 'research') {
    check('Summary', String(out.summary ?? ''));
    (out.steps as { title: string; why: string; citations?: string[] }[] | undefined)?.forEach((s, i) => {
      fix(s);
      check(`Step ${i + 1}`, `${s.title}. ${s.why}`);
    });
  } else {
    (out.paragraphs as { text: string; citations?: string[] }[] | undefined)?.forEach((p, i) => {
      fix(p);
      check(`Paragraph ${i + 1}`, p.text);
    });
  }
  return { output: out, warnings };
}

/** The facts, sources, and notes the output cites, so the UI can show them without another request. */
export function citedItems(output: unknown, context: AiContext): Record<string, CitedItem> {
  const ids = new Set(JSON.stringify(output).match(/\b[FSN]\d{1,4}\b/g) ?? []);
  const people = new Map(context.people.map((p) => [p.label, p]));
  const cited: Record<string, CitedItem> = {};
  for (const f of context.facts) {
    if (!ids.has(f.id)) continue;
    const who = f.personLabels.map((l) => people.get(l)?.name ?? l).join(' & ');
    const sources = f.sourceIds.map((s) => context.sources.find((x) => x.id === s)?.title).filter(Boolean).join('; ');
    cited[f.id] = {
      id: f.id,
      kind: 'fact',
      text: `${who}: ${f.label}${[f.date, f.place, f.detail].filter(Boolean).length ? ` — ${[f.date, f.place, f.detail].filter(Boolean).join(', ')}` : ''}${sources ? ` (Sources: ${sources})` : ' (no source cited)'}`,
      personIds: f.personLabels.map((l) => people.get(l)?.personId).filter((x): x is string => !!x),
      grade: f.grade,
    };
  }
  for (const s of context.sources) if (ids.has(s.id)) cited[s.id] = { id: s.id, kind: 'source', text: s.title };
  for (const n of context.notes) {
    if (ids.has(n.id)) cited[n.id] = { id: n.id, kind: 'note', text: `${people.get(n.personLabel)?.name ?? n.personLabel}: ${n.text.slice(0, 300)}`, personIds: [people.get(n.personLabel)?.personId].filter((x): x is string => !!x) };
  }
  return cited;
}
