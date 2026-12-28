import { authFetch, readApi } from '@/lib/api/authFetch';

const MAX_ATTEMPTS = 4;
const RETRY_DELAY_MS = 2500;

export type Confirmation = { ok: true; creditsAdded: number; balance: number } | { ok: false; message: string };

/**
 * Have the server check a payment with Stripe and add its credits. Retries
 * briefly, because a fresh payment can lag before Stripe reports it as
 * succeeded (BotMuseum's PaymentConfirmationPage). The webhook also credits
 * the payment, so nothing is lost if this gives up.
 */
export async function confirmCredits(paymentIntentId: string, isCancelled: () => boolean = () => false): Promise<Confirmation> {
  let message = 'Payment confirmation failed.';
  for (let attempt = 0; attempt < MAX_ATTEMPTS && !isCancelled(); attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
    const result = await authFetch('/api/credits/confirm', { method: 'POST', body: JSON.stringify({ paymentIntentId }) })
      .then((res) => readApi<{ creditsAdded: number; balance: number }>(res))
      .catch(() => ({ ok: false as const, code: 'network', message: 'Could not reach the server.' }));
    if (result.ok) return { ok: true, creditsAdded: result.data.creditsAdded, balance: result.data.balance };
    message = result.code === 'not_succeeded' ? 'Your bank has not confirmed the payment yet.' : result.message;
    // Only a payment that may still succeed is worth waiting for.
    if (!['not_succeeded', 'network', 'confirm_failed'].includes(result.code)) break;
  }
  return { ok: false, message };
}
