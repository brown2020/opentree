'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import { CREDIT_PACKS, DEFAULT_FREE_CREDITS, formatUsd } from '@/lib/credits/config';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';

const USES = [
  { key: 'ask' as const, title: 'Ask a question', description: 'An answer grounded in the family’s facts, with citations' },
  { key: 'research' as const, title: 'Next research steps', description: 'Gaps in the evidence and the records that could fill them' },
  { key: 'story' as const, title: 'Polish a life story', description: 'Readable prose that keeps every recorded fact' },
];

/** Balance, credit packs, what the assistant costs, and purchase history (after BotMuseum's pricing page). */
export function CreditsPage() {
  const { summary, loading, error, refresh } = useCreditsStore();

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!summary) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        {error ? <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p> : <LoadingSpinner size="lg" />}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <section className="text-center">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">AI credits</h1>
        <p className="mx-auto mt-2 max-w-2xl text-gray-600 dark:text-gray-300">
          Credits pay for the AI research assistant. Everyone starts with {DEFAULT_FREE_CREDITS.toLocaleString('en-US')} free credits; buy more when you need them. Everything else in OpenTree stays free.
        </p>
        <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white px-5 py-2 shadow-sm dark:border-gray-700 dark:bg-gray-800">
          <svg className="h-5 w-5 text-amber-500" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z" /></svg>
          <span className="text-gray-500 dark:text-gray-400">Your balance:</span>
          <span className="text-lg font-bold tabular-nums text-gray-900 dark:text-gray-100">{summary.balance.toLocaleString('en-US')} credits</span>
          {loading && <span className="sr-only">Refreshing</span>}
        </div>
      </section>

      {!summary.paymentsEnabled && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <strong>Payments are not configured yet.</strong> Buying credits is turned off on this server until Stripe keys are added. Your free credits still work.
        </div>
      )}

      <section aria-labelledby="packs-heading">
        <h2 id="packs-heading" className="sr-only">Credit packs</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CREDIT_PACKS.map((pack) => {
            const requests = Math.floor(pack.credits / summary.costs.ask);
            return (
              <div
                key={pack.amountCents}
                className={`relative flex flex-col rounded-2xl bg-white p-6 dark:bg-gray-800 ${pack.featured ? 'border-2 border-emerald-500 shadow-lg' : 'border border-gray-200 shadow-sm dark:border-gray-700'}`}
              >
                {pack.featured && (
                  <span className="absolute -top-3 right-5 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white">Biggest pack</span>
                )}
                <div className="text-sm font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">{pack.name}</div>
                <div className="mt-1 text-3xl font-extrabold text-gray-900 dark:text-gray-100">{formatUsd(pack.amountCents)}</div>
                <div className="mt-1 text-gray-600 dark:text-gray-300">{pack.credits.toLocaleString('en-US')} credits</div>
                <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">about {requests.toLocaleString('en-US')} questions</div>
                <div className="mt-auto pt-5">
                  {summary.paymentsEnabled ? (
                    <Link
                      href={`/credits/checkout?amount=${pack.amountCents}`}
                      className={`block rounded-lg px-4 py-2.5 text-center text-sm font-semibold transition-colors ${pack.featured ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'border border-emerald-600 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/30'}`}
                    >
                      Buy {pack.credits.toLocaleString('en-US')} credits
                    </Link>
                  ) : (
                    <span className="block cursor-not-allowed rounded-lg border border-gray-200 px-4 py-2.5 text-center text-sm text-gray-400 dark:border-gray-700">Not available yet</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-center text-xs text-gray-500 dark:text-gray-400">One-time purchases through Stripe. Credits never expire. No subscription.</p>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800" aria-labelledby="uses-heading">
        <h2 id="uses-heading" className="text-lg font-semibold text-gray-900 dark:text-gray-100">What credits are used for</h2>
        <ul className="mt-4 grid gap-4 sm:grid-cols-3">
          {USES.map((u) => (
            <li key={u.key} className="rounded-xl bg-gray-50 p-4 dark:bg-gray-900/40">
              <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">{u.title}</div>
              <div className="mt-1 text-2xl font-bold text-emerald-700 dark:text-emerald-400">{summary.costs[u.key]} credits</div>
              <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">{u.description}</div>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">
          If a request fails, its credits are returned automatically. Free record searches, charts, the research hub, and life stories written from your facts never use credits.
        </p>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800" aria-labelledby="history-heading">
        <h2 id="history-heading" className="text-lg font-semibold text-gray-900 dark:text-gray-100">Purchase history</h2>
        {summary.payments.length === 0 ? (
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">No purchases yet.</p>
        ) : (
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <tr><th className="py-2 font-medium">Date</th><th className="font-medium">Amount</th><th className="font-medium">Credits</th><th className="font-medium">Reference</th></tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {summary.payments.map((p) => (
                <tr key={p.paymentIntentId} className="text-gray-700 dark:text-gray-300">
                  <td className="py-2">{p.createdAt ? new Date(p.createdAt).toLocaleDateString() : '—'}</td>
                  <td>{formatUsd(p.amountCents)}</td>
                  <td>+{p.credits.toLocaleString('en-US')}</td>
                  <td className="font-mono text-xs text-gray-500 dark:text-gray-400">{p.paymentIntentId.slice(0, 14)}…</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
