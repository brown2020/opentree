'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuthStore } from '@/lib/stores/authStore';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import { authFetch, readApi } from '@/lib/api/authFetch';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';

const MAX_ATTEMPTS = 4;
const RETRY_DELAY_MS = 2500;
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Status = 'processing' | 'succeeded' | 'error';

/**
 * After Stripe redirects back: confirm the PaymentIntent with the server,
 * retrying briefly because a fresh payment can lag before Stripe reports it
 * as succeeded (BotMuseum's PaymentConfirmationPage). The webhook also
 * credits the payment, so a closed tab never loses credits.
 */
export function ConfirmationPanel({ paymentIntentId, redirectStatus }: { paymentIntentId: string; redirectStatus: string | null }) {
  const user = useAuthStore((s) => s.user);
  const initialized = useAuthStore((s) => s.initialized);
  const refresh = useCreditsStore((s) => s.refresh);
  const [status, setStatus] = useState<Status>('processing');
  const [creditsAdded, setCreditsAdded] = useState(0);
  const [balance, setBalance] = useState<number | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!paymentIntentId) {
      setStatus('error');
      setMessage('No payment reference found.');
      return;
    }
    if (redirectStatus === 'failed') {
      setStatus('error');
      setMessage('The payment did not go through. You have not been charged.');
      return;
    }
    if (!initialized || !user) return;
    let cancelled = false;
    (async () => {
      let last = 'Payment confirmation failed.';
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const result = await readApi<{ creditsAdded: number; balance: number }>(
          await authFetch('/api/credits/confirm', { method: 'POST', body: JSON.stringify({ paymentIntentId }) })
        ).catch(() => ({ ok: false as const, code: 'network', message: 'Could not reach the server.' }));
        if (cancelled) return;
        if (result.ok) {
          setCreditsAdded(result.data.creditsAdded);
          setBalance(result.data.balance);
          setStatus('succeeded');
          void refresh();
          return;
        }
        last = result.message;
        // Only a not-yet-succeeded payment is worth waiting for.
        if (result.code !== 'not_succeeded' && result.code !== 'network' && result.code !== 'confirm_failed') break;
        if (attempt < MAX_ATTEMPTS - 1) await delay(RETRY_DELAY_MS);
        if (cancelled) return;
      }
      setStatus('error');
      setMessage(last);
    })();
    return () => {
      cancelled = true;
    };
  }, [paymentIntentId, redirectStatus, initialized, user, refresh]);

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-sm dark:border-gray-700 dark:bg-gray-800">
      {status === 'processing' && (
        <div role="status" className="space-y-4">
          <div className="flex justify-center"><LoadingSpinner size="lg" /></div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Confirming your payment…</h1>
          <p className="text-gray-600 dark:text-gray-300">Adding your credits. This takes a few seconds.</p>
        </div>
      )}
      {status === 'succeeded' && (
        <div className="space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40">
            <svg className="h-8 w-8" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
          </div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Payment successful</h1>
          <p className="rounded-lg bg-emerald-50 px-4 py-3 font-semibold text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300">
            {creditsAdded.toLocaleString('en-US')} credits added{balance !== null ? ` · balance ${balance.toLocaleString('en-US')}` : ''}
          </p>
          <div className="flex flex-col gap-2">
            <Link href="/" className="rounded-lg bg-emerald-600 px-4 py-2.5 font-medium text-white hover:bg-emerald-700">Back to my trees</Link>
            <Link href="/credits" className="rounded-lg border border-gray-200 px-4 py-2.5 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700">View credits</Link>
          </div>
        </div>
      )}
      {status === 'error' && (
        <div className="space-y-4" role="alert">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Payment issue</h1>
          <p className="text-gray-600 dark:text-gray-300">{message}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400">If you were charged, your credits will be added automatically within a few minutes. Check your balance before buying again.</p>
          <Link href="/credits" className="block rounded-lg border border-gray-200 px-4 py-2.5 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700">Back to credits</Link>
        </div>
      )}
    </div>
  );
}
