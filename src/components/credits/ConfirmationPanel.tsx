'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { confirmCredits, type Confirmation } from '@/lib/credits/confirm';
import { safeReturnPath } from '@/lib/credits/returnPath';
import { useAuthStore } from '@/lib/stores/authStore';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';

const PRIMARY = 'block rounded-full bg-emerald-700 px-5 py-3 font-semibold text-white hover:bg-emerald-800';
const SECONDARY = 'block rounded-full border border-gray-300 px-5 py-3 font-medium text-gray-800 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-100 dark:hover:bg-gray-700';

/** After a payment that left the page: add the credits, then offer the way back to where the buyer was. */
export function ConfirmationPanel({ paymentIntentId, redirectStatus, returnTo }: { paymentIntentId: string; redirectStatus: string | null; returnTo: string | null }) {
  const uid = useAuthStore((s) => s.user?.uid);
  const initialized = useAuthStore((s) => s.initialized);
  const refresh = useCreditsStore((s) => s.refresh);
  const [answer, setAnswer] = useState<Confirmation | null>(null);
  const failed = !paymentIntentId ? 'No payment reference found.' : redirectStatus === 'failed' ? 'The payment did not go through. You have not been charged.' : null;

  useEffect(() => {
    if (failed || !initialized || !uid) return;
    let cancelled = false;
    void confirmCredits(paymentIntentId, () => cancelled).then((confirmed) => {
      if (cancelled) return;
      setAnswer(confirmed);
      if (confirmed.ok) void refresh();
    });
    return () => {
      cancelled = true;
    };
  }, [paymentIntentId, failed, initialized, uid, refresh]);

  const back = safeReturnPath(returnTo);
  const result: Confirmation | null = failed ? { ok: false, message: failed } : answer;
  return (
    <div className="mx-auto mt-6 max-w-md rounded-3xl bg-white p-8 text-center shadow-sm ring-1 ring-gray-200 dark:bg-gray-800 dark:ring-gray-700">
      {!result ? (
        <div role="status" className="space-y-4 py-6">
          <div className="flex justify-center"><LoadingSpinner size="lg" /></div>
          <h1 className="font-serif text-3xl text-gray-900 dark:text-gray-100">Adding your credits…</h1>
        </div>
      ) : result.ok ? (
        <>
          <h1 className="font-serif text-4xl tracking-tight text-balance text-gray-900 dark:text-gray-100">{result.creditsAdded.toLocaleString('en-US')} credits added</h1>
          <p className="mt-3 text-[17px] text-gray-600 dark:text-gray-300">Payment successful. You have {result.balance.toLocaleString('en-US')}.</p>
          <div className="mt-7 flex flex-col gap-2">
            <Link href={back} className={PRIMARY}>{back === '/' ? 'Back to my trees' : 'Go on where you were'}</Link>
            {back !== '/credits' && <Link href="/credits" className={SECONDARY}>View credits</Link>}
          </div>
        </>
      ) : (
        <div role="alert">
          <h1 className="font-serif text-3xl text-gray-900 dark:text-gray-100">Payment issue</h1>
          <p className="mt-3 text-gray-700 dark:text-gray-200">{result.message}</p>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">If you were charged, your credits will be added automatically within a few minutes. Check your balance before buying again.</p>
          <div className="mt-6 flex flex-col gap-2">
            <Link href="/credits" className={PRIMARY}>Back to credits</Link>
            {back !== '/' && back !== '/credits' && <Link href={back} className={SECONDARY}>Go back to where you were</Link>}
          </div>
        </div>
      )}
    </div>
  );
}
