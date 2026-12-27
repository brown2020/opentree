import type { UsageStore } from '@/lib/ai/assistant';
import { mapError } from '@/lib/ai/assistant';
import type { CreditStore } from '@/lib/credits/payments';
import { createMeter, type Meter } from '@/lib/researcher/meter';
import type { ResearcherConfig } from '@/lib/researcher/config';

export interface PaidDeps { credits: CreditStore; usage: UsageStore; config: ResearcherConfig; now?(): number }
export type PaidResult<T> = { ok: true; value: T; charged: number; balance: number } | { ok: false; status: number; body: Record<string, unknown> };

/**
 * Do one paid piece of work: hold the most it can cost from the person's
 * credits and the month's budget, do it, then charge what it really cost.
 * If it fails, the person pays nothing.
 */
export async function paidCall<T>(uid: string, maxCredits: number, deps: PaidDeps, work: (meter: Meter, signal: AbortSignal) => Promise<T>, timeoutMs = 240_000): Promise<PaidResult<T>> {
  const { credits, usage, config, now = Date.now } = deps;
  const key = `family-${crypto.randomUUID()}`;
  const paid = await credits.debit(uid, maxCredits, key);
  if (!paid.ok) return { ok: false, status: 402, body: { code: 'credits', message: `This needs up to ${maxCredits} credits and you have ${paid.balance}.`, balance: paid.balance } };
  const meter = createMeter();
  const settle = () => usage.settle({ uid, requestId: key, costUsd: meter.usd(), inputTokens: meter.inputTokens(), outputTokens: meter.outputTokens(), now: now() });
  let held;
  try {
    held = await usage.reserve({ uid, requestId: key, maxCostUsd: maxCredits / config.creditsPerUsd, capUsd: config.monthlyBudgetUsd, now: now(), background: true });
  } catch (error) {
    await credits.refund(uid, key);
    throw error;
  }
  if (!held.ok) {
    await credits.refund(uid, key);
    return { ok: false, status: 429, body: { code: 'budget', message: 'OpenTree has reached its AI budget for this month. You can still add everything by hand.' } };
  }
  try {
    const value = await work(meter, AbortSignal.timeout(timeoutMs));
    await settle().catch(() => undefined);
    const used = Math.min(maxCredits, Math.max(1, Math.ceil(meter.usd() * config.creditsPerUsd)));
    const back = await credits.settleDebit(uid, key, used);
    return { ok: true, value, charged: maxCredits - back, balance: paid.balance + back };
  } catch (error) {
    await settle().catch(() => undefined);
    await credits.refund(uid, key).catch(() => undefined);
    console.error('Family AI call failed', error instanceof Error ? `${error.name}: ${error.message.slice(0, 200)}` : 'unknown');
    const mapped = mapError(error);
    return { ok: false, status: mapped.status, body: { ...mapped.body } };
  }
}
