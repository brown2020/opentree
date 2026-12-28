'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import type { PaymentRecord } from '@/lib/credits/payments';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import { DEFAULT_FREE_CREDITS, formatUsd } from '@/lib/credits/config';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { Covers, EXAMPLE, FULL_PACK, Headline, SMALL_PACKS } from './PackOffer';

const n = (value: number) => value.toLocaleString('en-US');

/** Balance, the credit packs, what credits do, and purchase history. */
export function CreditsPage() {
  const { summary, error, refresh } = useCreditsStore();

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!summary) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        {error ? <p role="alert" className="text-red-800 dark:text-red-300">{error}</p> : <LoadingSpinner size="lg" />}
      </div>
    );
  }
  const { paymentsEnabled, balance, usable, paid, testMode } = summary;

  return (
    <div className="mx-auto max-w-5xl pb-20">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2 pt-2">
        <h1 className="font-serif text-4xl tracking-tight text-gray-900 sm:text-5xl dark:text-gray-100">AI credits</h1>
        <p className="text-lg text-gray-700 dark:text-gray-200">You have <strong className="font-semibold tabular-nums">{n(balance)} credits</strong></p>
      </header>
      {usable < balance && !testMode && (
        <p role="status" className="mt-4 rounded-2xl bg-amber-50 px-5 py-4 text-[15px] leading-relaxed text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
          {paid > 0 ? `Your ${n(paid)} bought credits work now.` : 'Credits you buy work right away.'} Free credits share a monthly allowance with everyone on OpenTree, and it is nearly or fully used up until next month.
        </p>
      )}
      {!paymentsEnabled && (
        <p role="status" className="mt-4 rounded-2xl bg-amber-50 px-5 py-4 text-[15px] text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
          <strong>Payments are not configured yet.</strong> Buying credits is turned off on this server until Stripe keys are added. Your free credits still work.
        </p>
      )}

      <section aria-labelledby="full-pack" className="mt-6 grid gap-8 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-gray-200 sm:p-10 lg:grid-cols-[1fr_1.15fr] lg:gap-14 dark:bg-gray-800 dark:ring-gray-700">
        <div>
          <h2 id="full-pack" className="max-w-[24ch] font-serif text-4xl leading-[1.08] tracking-tight text-gray-900 sm:text-5xl dark:text-gray-100"><Headline /></h2>
          <p className="mt-6 font-serif text-5xl tabular-nums text-gray-900 dark:text-gray-100">{formatUsd(FULL_PACK.amountCents)}</p>
          <p className="mt-1 text-lg text-gray-700 dark:text-gray-200">once, for {n(FULL_PACK.credits)} credits</p>
          <Buy enabled={paymentsEnabled} amountCents={FULL_PACK.amountCents} className="mt-6 block rounded-full bg-emerald-700 px-6 py-3.5 text-center font-semibold text-white hover:bg-emerald-800">Get {n(FULL_PACK.credits)} credits</Buy>
          <p className="mt-3 text-[15px] text-gray-600 dark:text-gray-400">No subscription. Credits never expire.</p>
        </div>
        <div>
          <Covers />
          <p className="border-t border-gray-200 pt-3 text-[15px] leading-relaxed text-gray-600 dark:border-gray-700 dark:text-gray-300">{EXAMPLE}</p>
        </div>
      </section>

      <section aria-labelledby="small-packs" className="mt-10">
        <h2 id="small-packs" className="font-serif text-2xl text-gray-900 dark:text-gray-100">Start smaller</h2>
        <ul className="mt-3 divide-y divide-gray-200 border-y border-gray-200 dark:divide-gray-700 dark:border-gray-700">
          {SMALL_PACKS.map((pack) => (
            <li key={pack.amountCents} className="flex items-center justify-between gap-4 py-3">
              <span className="text-lg text-gray-900 dark:text-gray-100">{n(pack.credits)} credits</span>
              <span className="flex items-center gap-4 sm:gap-6">
                <span className="text-lg tabular-nums text-gray-700 dark:text-gray-200">{formatUsd(pack.amountCents)}</span>
                <Buy enabled={paymentsEnabled} amountCents={pack.amountCents} label={`Buy ${n(pack.credits)} credits`} className="flex min-h-11 items-center rounded-full border border-gray-300 px-5 font-medium text-gray-900 hover:border-emerald-700 hover:bg-emerald-50 dark:border-gray-600 dark:text-gray-100 dark:hover:bg-emerald-950/50">Buy</Buy>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="fair" className="mt-10 max-w-[68ch]">
        <h2 id="fair" className="font-serif text-2xl text-gray-900 dark:text-gray-100">How credits work</h2>
        <p className="mt-3 leading-relaxed text-gray-700 dark:text-gray-200">
          Everyone starts with {n(DEFAULT_FREE_CREDITS)} free credits, which share a monthly allowance with other people. Credits you buy are yours alone and always work. You pay for what a job really used; the rest comes back, and a job that fails costs nothing. Questions about a person take {summary.costs.ask}, suggested next steps {summary.costs.research}, and polishing a life story {summary.costs.story}. The free search, charts, and everything else in OpenTree use no credits.
        </p>
      </section>

      <section className="mt-10" aria-labelledby="history-heading">
        <h2 id="history-heading" className="font-serif text-2xl text-gray-900 dark:text-gray-100">Purchase history</h2>
        {summary.payments.length === 0 ? (
          <p className="mt-2 text-gray-600 dark:text-gray-400">No purchases yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-gray-200 border-y border-gray-200 dark:divide-gray-700 dark:border-gray-700">
            {summary.payments.map((p) => (
              <li key={p.paymentIntentId} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 py-3 text-gray-800 dark:text-gray-200">
                <span className="font-medium">{n(p.credits)} credits{state(p) && <span className="ml-2 text-sm font-normal text-gray-600 dark:text-gray-400">{state(p)}</span>}</span>
                <span className="text-[15px] tabular-nums text-gray-600 dark:text-gray-400">{formatUsd(p.amountCents)}{p.createdAt ? `, ${new Date(p.createdAt).toLocaleDateString()}` : ''}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

const state = (p: PaymentRecord) =>
  p.disputed ? 'Contested with your bank' : p.refundedCents ? (p.refundedCents >= p.amountCents ? 'Refunded' : `${formatUsd(p.refundedCents)} refunded`) : p.mode === 'test' ? 'Test payment' : '';

function Buy({ enabled, amountCents, label, className, children }: { enabled: boolean; amountCents: number; label?: string; className: string; children: React.ReactNode }) {
  if (!enabled) return <span className="flex min-h-11 items-center justify-center rounded-full border border-gray-200 px-5 text-gray-500 dark:border-gray-700 dark:text-gray-400">Not available yet</span>;
  return <Link href={`/credits/checkout?amount=${amountCents}`} aria-label={label} className={className}>{children}</Link>;
}
