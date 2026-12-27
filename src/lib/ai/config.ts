/**
 * Server-side configuration for the AI research assistant. Everything here
 * reads environment variables at request time; nothing is exposed to the
 * browser except the derived `enabled` flag and reason.
 */

export const DEFAULT_AI_MODEL = 'anthropic/claude-sonnet-5.5';
/** Steve's approved ceiling. Env can lower it, never raise it. */
export const MAX_MONTHLY_BUDGET_USD = 20;

/** USD per token, from the AI Gateway model list. Unknown models use the fallback, which is deliberately high. */
const PRICES: Record<string, { input: number; output: number }> = {
  'anthropic/claude-sonnet-5.5': { input: 0.000002, output: 0.00001 },
  'anthropic/claude-sonnet-5': { input: 0.000002, output: 0.00001 },
  'anthropic/claude-haiku-5.5': { input: 0.0000001, output: 0.0000005 },
  'anthropic/claude-haiku-4.5': { input: 0.000001, output: 0.000005 },
  'openai/gpt-5.4-mini': { input: 0.00000075, output: 0.0000045 },
  'openai/gpt-5-mini': { input: 0.00000025, output: 0.000002 },
  'anthropic/claude-sonnet-5.6': { input: 0.000002, output: 0.00001 },
  'anthropic/claude-opus-5.6': { input: 0.000004, output: 0.00002 },
  'openai/gpt-6.1-terra': { input: 0.000001, output: 0.000005 },
  'openai/gpt-6-luna': { input: 0.0000001, output: 0.0000005 },
  'openai/gpt-6.2-sol': { input: 0.000002, output: 0.00001 },
  'spacexai/grok-4.7': { input: 0.000002, output: 0.000006 },
  'google/gemini-3.8-flash': { input: 0.00000075, output: 0.00000375 },
  'google/gemini-3.6-flash': { input: 0.00000075, output: 0.00000375 },
};
const FALLBACK_PRICE = { input: 0.000005, output: 0.000025 };

export function modelPrice(model: string): { input: number; output: number } {
  return PRICES[model] ?? FALLBACK_PRICE;
}

export interface AiConfig {
  enabled: boolean;
  /** Why the assistant is off, for the disabled state in the UI. */
  reason: string | null;
  model: string;
  monthlyBudgetUsd: number;
  /** Local-only canned model for trying the UI without spending; ignored in production. */
  fakeModel: boolean;
}

type Env = Record<string, string | undefined>;

export function hasAdminCredentials(env: Env = process.env): boolean {
  if (env.FIRESTORE_EMULATOR_HOST && env.NODE_ENV !== 'production') return true;
  return !!(env.FIREBASE_ADMIN_CLIENT_EMAIL && env.FIREBASE_ADMIN_PRIVATE_KEY);
}

export function getAiConfig(env: Env = process.env): AiConfig {
  const fakeModel = env.AI_FAKE_MODEL === '1' && env.NODE_ENV !== 'production';
  const requested = Number.parseFloat(env.AI_MONTHLY_BUDGET_USD ?? '');
  const monthlyBudgetUsd =
    Number.isFinite(requested) && requested > 0 ? Math.min(requested, MAX_MONTHLY_BUDGET_USD) : MAX_MONTHLY_BUDGET_USD;
  const model = env.AI_GATEWAY_MODEL?.trim() || DEFAULT_AI_MODEL;
  let reason: string | null = null;
  if (!env.AI_GATEWAY_API_KEY && !fakeModel) reason = 'The AI assistant is not configured on this server (AI_GATEWAY_API_KEY is not set).';
  else if (!hasAdminCredentials(env)) reason = 'The AI assistant is not configured on this server (Firebase Admin credentials are not set).';
  else if (env.AI_ASSISTANT_DISABLED === '1') reason = 'The AI assistant has been turned off by the site owner.';
  return { enabled: reason === null, reason, model, monthlyBudgetUsd, fakeModel };
}
