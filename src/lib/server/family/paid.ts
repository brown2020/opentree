import type { UsageStore } from '@/lib/ai/assistant';
import { mapError } from '@/lib/ai/assistant';
import type { CreditStore } from '@/lib/credits/payments';
import { ALLOWANCE_USED_UP, holdForWork } from '@/lib/credits/hold';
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
  const hold = await holdForWork({ uid, key, credits: maxCredits, usd: maxCredits / config.creditsPerUsd, now: now(), background: true }, { credits, usage, capUsd: config.monthlyBudgetUsd });
  if (!hold.ok) {
    if (hold.code === 'credits') return { ok: false, status: 402, body: { code: 'credits', message: `This needs up to ${maxCredits} credits and you have ${hold.balance}.`, balance: hold.balance, cost: maxCredits } };
    return { ok: false, status: 429, body: { code: 'budget', message: `${ALLOWANCE_USED_UP} You can still add everything by hand.`, cost: maxCredits } };
  }
  const meter = createMeter();
  const close = (used: number) => hold.close({ credits: used, costUsd: meter.usd(), inputTokens: meter.inputTokens(), outputTokens: meter.outputTokens() });
  try {
    const value = await work(meter, AbortSignal.timeout(timeoutMs));
    const { returned } = await close(Math.min(maxCredits, Math.max(1, Math.ceil(meter.usd() * config.creditsPerUsd))));
    return { ok: true, value, charged: maxCredits - returned, balance: hold.balance + returned };
  } catch (error) {
    await close(0).catch(() => undefined);
    console.error('Family AI call failed', error instanceof Error ? `${error.name}: ${error.message.slice(0, 200)}` : 'unknown');
    const mapped = mapError(error);
    return { ok: false, status: mapped.status, body: { ...mapped.body } };
  }
}
