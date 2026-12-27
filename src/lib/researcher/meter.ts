import type { LanguageModelUsage } from 'ai';
import { modelPrice } from '@/lib/ai/config';

/** What the provider says a call cost, when it says so. */
export function reportedCost(metadata: unknown): number | null {
  const raw = (metadata as { gateway?: { cost?: unknown } } | undefined)?.gateway?.cost;
  const n = typeof raw === 'string' ? Number.parseFloat(raw) : typeof raw === 'number' ? raw : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Adds up the real cost of a piece of work, call by call, so it can stop at its limit. */
export interface Meter {
  add(model: string, usage: Pick<LanguageModelUsage, 'inputTokens' | 'outputTokens'>, metadata?: unknown): void;
  /** Work that is not priced by tokens, such as a picture or a minute of audio. */
  addUsd(estimate: number, metadata?: unknown): void;
  usd(): number;
  inputTokens(): number;
  outputTokens(): number;
}

export function createMeter(): Meter {
  let usd = 0;
  let input = 0;
  let output = 0;
  return {
    add(model, usage, metadata) {
      const price = modelPrice(model);
      input += usage.inputTokens ?? 0;
      output += usage.outputTokens ?? 0;
      usd += reportedCost(metadata) ?? (usage.inputTokens ?? 0) * price.input + (usage.outputTokens ?? 0) * price.output;
    },
    addUsd(estimate, metadata) { usd += reportedCost(metadata) ?? estimate; },
    usd: () => usd,
    inputTokens: () => input,
    outputTokens: () => output,
  };
}
