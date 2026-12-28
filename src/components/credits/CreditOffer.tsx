'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { confirmCredits, type Confirmation } from '@/lib/credits/confirm';
import { formatUsd } from '@/lib/credits/config';
import { shortfall } from '@/lib/credits/shortfall';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import { APP_SHELL_ID, useOfferStore, type Offer } from '@/lib/stores/offerStore';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { Covers, EXAMPLE, FULL_PACK, Headline, SMALL_PACKS, packName } from './PackOffer';
import { PayForm } from './PayForm';

export default function CreditOffer() {
  const offer = useOfferStore((s) => s.offer);
  return offer && typeof document !== 'undefined' ? createPortal(<OfferDialog offer={offer} />, document.body) : null;
}

/**
 * Buying credits without leaving the page. Not a native dialog: Stripe adds
 * its bank check to the end of the page, where a native one would block it.
 */
function OfferDialog({ offer }: { offer: Offer }) {
  const close = useOfferStore((s) => s.close);
  const { summary, error, refresh } = useCreditsStore();
  const [amount, setAmount] = useState(FULL_PACK.amountCents);
  const [step, setStep] = useState<'offer' | 'pay' | 'confirming' | 'done'>('offer');
  const [result, setResult] = useState<Confirmation | null>(null);
  const [paying, setPaying] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const [returnTo] = useState(() => offer.returnTo ?? `${window.location.pathname}${window.location.search}`);
  const locked = paying || step === 'confirming';

  useEffect(() => { if (!useCreditsStore.getState().summary) void refresh(); }, [refresh]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const shell = document.getElementById(APP_SHELL_ID);
    const { overflow } = document.body.style;
    shell?.setAttribute('inert', '');
    document.body.style.overflow = 'hidden';
    return () => {
      shell?.removeAttribute('inert');
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, []);
  useEffect(() => { panel.current?.focus(); }, [step]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !locked) close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, locked]);

  const paid = async (paymentIntentId: string) => {
    setStep('confirming');
    const confirmed = await confirmCredits(paymentIntentId);
    if (confirmed.ok) await refresh();
    setResult(confirmed);
    setStep('done');
  };

  const short = summary && offer.need ? shortfall(summary, offer.need) : null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget && !locked) close(); }}>
      <div
        ref={panel} role="dialog" aria-modal="true" aria-labelledby="offer-title" tabIndex={-1}
        className="relative max-h-[94dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white px-6 pt-7 pb-8 shadow-2xl focus:outline-none sm:rounded-3xl sm:px-9 sm:pt-9 dark:bg-gray-800"
      >
        {!locked && (
          <button type="button" onClick={close} aria-label="Close" className="absolute top-4 right-4 grid size-11 place-items-center rounded-full text-2xl text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700">×</button>
        )}
        {step === 'offer' && (
          <>
            <h2 id="offer-title" className="pr-10 font-serif text-3xl leading-tight tracking-tight text-gray-900 dark:text-gray-100"><Headline /></h2>
            {short && <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-[15px] text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">{short.message}</p>}
            <p className="mt-5 flex flex-wrap items-baseline gap-x-3 text-gray-900 dark:text-gray-100">
              <span className="font-serif text-5xl tabular-nums">{formatUsd(FULL_PACK.amountCents)}</span>
              <span className="text-lg">once, for {FULL_PACK.credits.toLocaleString('en-US')} credits</span>
            </p>
            {error && !summary && <p role="alert" className="mt-4 text-sm text-red-800 dark:text-red-300">{error}</p>}
            {summary && !summary.paymentsEnabled ? (
              <p className="mt-6 rounded-xl bg-gray-100 px-4 py-3 text-sm text-gray-700 dark:bg-gray-700 dark:text-gray-200">Payments are not configured on this server yet. Your free credits still work.</p>
            ) : (
              <>
                <button type="button" disabled={!summary} onClick={() => { setAmount(FULL_PACK.amountCents); setStep('pay'); }} className="mt-5 w-full rounded-full bg-emerald-700 py-3.5 text-base font-semibold text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:opacity-60">
                  Get {FULL_PACK.credits.toLocaleString('en-US')} credits
                </button>
                <p className="mt-3 text-center text-sm text-gray-600 dark:text-gray-400">No subscription. Credits never expire.</p>
              </>
            )}
            <div className="mt-6"><Covers /></div>
            <p className="border-t border-gray-200 pt-3 text-[15px] leading-relaxed text-gray-600 dark:border-gray-700 dark:text-gray-300">{EXAMPLE}</p>
            {summary?.paymentsEnabled && (
                <div className="mt-6">
                  <p className="text-sm text-gray-600 dark:text-gray-400">Or start smaller</p>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {SMALL_PACKS.map((p) => (
                      <button key={p.amountCents} type="button" disabled={!summary} onClick={() => { setAmount(p.amountCents); setStep('pay'); }} className="rounded-xl border border-gray-300 px-2 py-2.5 text-center hover:border-emerald-600 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:opacity-60 dark:border-gray-600 dark:hover:bg-emerald-950/50">
                        <span className="block font-semibold text-gray-900 tabular-nums dark:text-gray-100">{formatUsd(p.amountCents)}</span>
                        <span className="block text-sm text-gray-600 dark:text-gray-400">{p.credits.toLocaleString('en-US')} credits</span>
                      </button>
                    ))}
                  </div>
                </div>
            )}
          </>
        )}
        {step === 'pay' && summary?.publishableKey && (
          <>
            <h2 id="offer-title" className="pr-12 font-serif text-3xl tracking-tight text-gray-900 dark:text-gray-100">{packName(amount)}</h2>
            <p className="mt-1 text-[15px] text-gray-600 dark:text-gray-300">One payment. No subscription.</p>
            <div className="mt-5"><PayForm publishableKey={summary.publishableKey} amountCents={amount} testMode={summary.testMode} returnTo={returnTo} onPaid={(id) => void paid(id)} onBusy={setPaying} /></div>
            <button type="button" disabled={paying} onClick={() => setStep('offer')} className="mx-auto mt-3 block min-h-11 px-4 text-[15px] font-medium text-emerald-700 hover:underline disabled:opacity-50 dark:text-emerald-400">Back</button>
          </>
        )}
        {step === 'confirming' && (
          <div role="status" className="py-14 text-center">
            <div className="flex justify-center"><LoadingSpinner size="lg" /></div>
            <h2 id="offer-title" className="mt-5 font-serif text-3xl text-gray-900 dark:text-gray-100">Adding your credits…</h2>
          </div>
        )}
        {step === 'done' && result && (
          <div className="py-6 text-center" role="status">
            <h2 id="offer-title" className="font-serif text-4xl tracking-tight text-balance text-gray-900 dark:text-gray-100">{result.ok ? `${result.creditsAdded.toLocaleString('en-US')} credits added` : 'Your credits are on their way'}</h2>
            <p className="mx-auto mt-3 max-w-[40ch] text-[17px] leading-relaxed text-gray-600 dark:text-gray-300">
              {result.ok
                ? `You have ${result.balance.toLocaleString('en-US')}. Everything is as you left it.`
                : `${result.message} If the payment goes through, your credits are added by themselves within a few minutes. Check your balance before you buy again.`}
            </p>
            <button type="button" onClick={close} className="mt-7 w-full rounded-full bg-emerald-700 py-3.5 text-base font-semibold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">Continue</button>
          </div>
        )}
      </div>
    </div>
  );
}
