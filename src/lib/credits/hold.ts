import type { ReserveResult } from '@/lib/ai/budget';
import { splitCost } from './wallet';
import type { CreditStore, Funds, Held } from './payments';

/** The parts of the AI usage store this needs. */
interface Usage {
  reserve(input: { uid: string; requestId: string; maxCostUsd: number; capUsd: number; now: number; background?: boolean; paid?: boolean }): Promise<ReserveResult>;
  settle(input: { uid: string; requestId: string; costUsd: number; paidUsd?: number; inputTokens: number; outputTokens: number; now: number }): Promise<{ monthSpentUsd: number }>;
  monthSpent(now: number): Promise<number>;
}

export interface HoldRequest {
  uid: string;
  key: string;
  credits: number;
  /** The most the work can cost in AI use. */
  usd: number;
  now: number;
  background?: boolean;
}
export interface HoldDeps { credits?: CreditStore; usage: Usage; capUsd: number }

export interface OpenHold {
  ok: true;
  balance: number;
  /**
   * Record what the work cost and charge for it. `credits: 0` when it failed:
   * the person pays nothing, but the cost still counts against whoever funded it.
   */
  close(use: { credits: number; costUsd: number; inputTokens: number; outputTokens: number }): Promise<{ monthSpentUsd: number; returned: number }>;
}
export type HoldFailure = { ok: false; code: 'credits' | 'budget_exhausted' | 'rate_limited'; message: string; retryAfterSeconds?: number; balance?: number };

export const ALLOWANCE_USED_UP = 'This month’s free AI use for everyone on OpenTree is used up. It starts again next month. Credits you buy work right away.';

/** How many credits someone can use right now: all bought ones, and others as far as the free monthly allowance goes. */
export const usableCredits = (funds: Pick<Funds, 'balance' | 'paid'>, allowanceLeftUsd: number, creditsPerUsd: number): number =>
  Math.min(funds.balance, funds.paid + Math.max(0, Math.floor(allowanceLeftUsd * creditsPerUsd + 1e-6)));

/**
 * Hold credits for one piece of AI work, and hold its cost against whoever
 * pays for it. Bought credits pay for themselves. The rest shares the site's
 * monthly allowance, which never goes over its cap.
 */
export async function holdForWork(request: HoldRequest, { credits, usage, capUsd }: HoldDeps): Promise<OpenHold | HoldFailure> {
  const { uid, usd, now, background } = request;
  const attempt = async (key: string, maxCapped: number): Promise<OpenHold | (HoldFailure & { held?: Held })> => {
    let held: Held = { capped: request.credits, paid: 0, cappedUsd: usd, paidUsd: 0 };
    let balance = 0;
    if (credits) {
      const debit = await credits.debit(uid, request.credits, key, { usd, maxCapped });
      if (!debit.ok) return { ok: false, code: debit.reason === 'credits' ? 'credits' : 'budget_exhausted', message: ALLOWANCE_USED_UP, balance: debit.balance };
      ({ held, balance } = debit);
    }
    const paid = held.paid > 0 && held.capped === 0;
    if (!(paid && background)) {
      let reserved: ReserveResult;
      try {
        reserved = await usage.reserve({ uid, requestId: key, maxCostUsd: paid ? 0 : held.cappedUsd, capUsd, now, background, ...(paid ? { paid } : {}) });
      } catch (error) {
        await credits?.refund(uid, key).catch(() => undefined);
        throw error;
      }
      if (!reserved.ok) {
        await credits?.refund(uid, key);
        return { ok: false, code: reserved.code, message: reserved.message, retryAfterSeconds: reserved.retryAfterSeconds, held };
      }
    }
    return {
      ok: true, balance,
      async close({ credits: used, costUsd, inputTokens, outputTokens }) {
        const cost = splitCost(held, costUsd);
        const [month, returned] = await Promise.all([
          usage.settle({ uid, requestId: key, costUsd: cost.cappedUsd, ...(cost.paidUsd > 0 ? { paidUsd: cost.paidUsd } : {}), inputTokens, outputTokens, now }),
          credits ? credits.settleDebit(uid, key, used, { costUsd }) : 0,
        ]);
        return { ...month, returned };
      },
    };
  };

  const room = capUsd - (credits ? await usage.monthSpent(now) : 0);
  const share = usd > 0 ? Math.min(1, Math.max(0, room) / usd) : 1;
  const first = await attempt(request.key, Math.floor(request.credits * share));
  // Others used up the allowance in the same moment. Bought credits still work.
  if (first.ok || first.code !== 'budget_exhausted' || !first.held) return first;
  return attempt(`${request.key}-paid`, 0);
}
