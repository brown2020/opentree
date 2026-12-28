'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import { isAllowedAmount } from '@/lib/credits/config';
import { safeReturnPath } from '@/lib/credits/returnPath';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { packName } from './PackOffer';
import { PayForm } from './PayForm';

/** Checkout on its own page, for links to one pack. Inside the app, CreditOffer does this without leaving the page. */
export function CheckoutPanel({ amountCents, returnTo }: { amountCents: number; returnTo: string | null }) {
  const { summary, error, refresh } = useCreditsStore();
  const router = useRouter();
  useEffect(() => {
    if (!summary) void refresh();
  }, [summary, refresh]);

  const back = returnTo ? safeReturnPath(returnTo) : '/';
  if (!isAllowedAmount(amountCents)) {
    return <Card title="Choose a credit pack"><p className="mt-2 text-gray-600 dark:text-gray-300">That amount isn’t one of the credit packs.</p></Card>;
  }
  if (!summary) {
    return <Card>{error ? <p role="alert" className="text-red-800 dark:text-red-300">{error}</p> : <div className="flex justify-center py-8"><LoadingSpinner size="lg" /></div>}</Card>;
  }
  if (!summary.paymentsEnabled || !summary.publishableKey) {
    return <Card title="Payments are not configured"><p className="mt-2 text-gray-600 dark:text-gray-300">Buying credits is turned off on this server until Stripe keys are added. Your free credits still work.</p></Card>;
  }
  return (
    <Card title={packName(amountCents)}>
      <p className="mt-1 mb-5 text-gray-600 dark:text-gray-300">One payment. No subscription. Credits never expire.</p>
      <PayForm
        publishableKey={summary.publishableKey} amountCents={amountCents} testMode={summary.testMode} returnTo={back}
        onPaid={(id) => router.replace(`/credits/success?payment_intent=${encodeURIComponent(id)}&return=${encodeURIComponent(back)}`)}
      />
    </Card>
  );
}

function Card({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto mt-6 max-w-lg rounded-3xl bg-white p-7 shadow-sm ring-1 ring-gray-200 sm:p-9 dark:bg-gray-800 dark:ring-gray-700">
      {title && <h1 className="font-serif text-3xl tracking-tight text-gray-900 dark:text-gray-100">{title}</h1>}
      {children}
      <Link href="/credits" className="mt-4 flex min-h-11 items-center justify-center text-[15px] font-medium text-emerald-700 hover:underline dark:text-emerald-400">Back to credits</Link>
    </div>
  );
}
