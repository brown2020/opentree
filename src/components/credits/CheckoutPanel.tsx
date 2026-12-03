'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import type { Stripe } from '@stripe/stripe-js';
// The default entry injects Stripe.js on import; `pure` waits for loadStripe() (as BotMuseum does).
import { loadStripe } from '@stripe/stripe-js/pure';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import { CREDIT_PACKS, formatUsd, isAllowedAmount } from '@/lib/credits/config';
import { authFetch, readApi } from '@/lib/api/authFetch';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';

function newAttemptId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

const stripePromises = new Map<string, Promise<Stripe | null>>();
function stripeFor(key: string) {
  if (!stripePromises.has(key)) stripePromises.set(key, loadStripe(key));
  return stripePromises.get(key)!;
}

/** Credit checkout with Stripe Elements (after BotMuseum's PaymentCheckoutPage). */
export function CheckoutPanel({ amountCents }: { amountCents: number }) {
  const { summary, error, refresh } = useCreditsStore();
  useEffect(() => {
    if (!summary) void refresh();
  }, [summary, refresh]);

  const pack = CREDIT_PACKS.find((p) => p.amountCents === amountCents);
  if (!isAllowedAmount(amountCents) || !pack) {
    return (
      <Card>
        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">Choose a credit pack</h1>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">That amount isn’t one of the credit packs.</p>
        <BackLink />
      </Card>
    );
  }
  if (!summary) {
    return <Card>{error ? <p className="text-sm text-rose-600">{error}</p> : <div className="flex justify-center py-8"><LoadingSpinner size="lg" /></div>}</Card>;
  }
  if (!summary.paymentsEnabled || !summary.publishableKey) {
    return (
      <Card>
        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">Payments are not configured</h1>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">Buying credits is turned off on this server until Stripe keys are added. Your free credits still work.</p>
        <BackLink />
      </Card>
    );
  }

  return (
    <Elements
      stripe={stripeFor(summary.publishableKey)}
      options={{
        mode: 'payment',
        amount: amountCents,
        currency: 'usd',
        appearance: { theme: 'stripe', variables: { colorPrimary: '#059669', borderRadius: '8px' } },
      }}
    >
      <CheckoutForm amountCents={amountCents} credits={pack.credits} />
    </Elements>
  );
}

function CheckoutForm({ amountCents, credits }: { amountCents: number; credits: number }) {
  const stripe = useStripe();
  const elements = useElements();
  const [clientSecret, setClientSecret] = useState('');
  const [initError, setInitError] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  // One PaymentIntent per checkout visit, even across StrictMode double mounts (server idempotency key).
  const [attemptId] = useState(newAttemptId);
  const submittingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const result = await readApi<{ clientSecret: string }>(
        await authFetch('/api/credits/payment-intent', { method: 'POST', body: JSON.stringify({ amountCents, attemptId }) })
      );
      if (cancelled) return;
      if (result.ok) setClientSecret(result.data.clientSecret);
      else setInitError(result.message);
    })().catch(() => !cancelled && setInitError('Could not start the payment. Please try again.'));
    return () => {
      cancelled = true;
    };
  }, [amountCents, attemptId]);

  useEffect(() => {
    if (paymentError || initError) errorRef.current?.focus();
  }, [paymentError, initError]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements || !clientSecret || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setPaymentError(null);
    try {
      const { error: submitError } = await elements.submit();
      if (submitError) {
        setPaymentError(submitError.message ?? 'Payment failed');
        return;
      }
      const { error } = await stripe.confirmPayment({
        elements,
        clientSecret,
        confirmParams: { return_url: `${window.location.origin}/credits/success?amount=${amountCents}` },
      });
      // Only reached on an immediate error (e.g. a declined card); success redirects to return_url.
      if (error) setPaymentError(error.message ?? 'Payment failed');
    } catch {
      setPaymentError('Payment failed. Please try again.');
    } finally {
      setSubmitting(false);
      submittingRef.current = false;
    }
  };

  return (
    <div className="mx-auto max-w-lg overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl dark:border-gray-700 dark:bg-gray-800">
      <div className="bg-gradient-to-r from-emerald-600 to-teal-600 p-8 text-center text-white">
        <h1 className="text-2xl font-bold">Buy AI credits</h1>
        <div className="mt-4 rounded-lg bg-white/15 p-4">
          <p className="text-lg font-semibold">{credits.toLocaleString('en-US')} credits</p>
          <p className="text-3xl font-bold">{formatUsd(amountCents)}</p>
          <p className="mt-1 text-sm opacity-90">One-time purchase · credits never expire</p>
        </div>
      </div>
      <form onSubmit={submit} className="space-y-5 p-8">
        <p className="text-center text-xs text-gray-500 dark:text-gray-400">Secured by Stripe. OpenTree never sees your card number.</p>
        {initError ? (
          <div ref={errorRef} tabIndex={-1} role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
            {initError}
          </div>
        ) : clientSecret ? (
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-white">
            <PaymentElement options={{ layout: { type: 'tabs', defaultCollapsed: false } }} />
          </div>
        ) : (
          <div className="flex flex-col items-center py-6" role="status">
            <LoadingSpinner size="md" />
            <p className="mt-3 text-sm text-gray-500">Starting secure payment…</p>
          </div>
        )}
        {paymentError && (
          <div ref={errorRef} tabIndex={-1} role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
            {paymentError} Check your payment details and try again.
          </div>
        )}
        <button
          type="submit"
          disabled={!stripe || !elements || !clientSecret || submitting}
          className="w-full rounded-xl bg-emerald-600 py-3.5 text-base font-semibold text-white shadow hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? 'Processing payment…' : `Pay ${formatUsd(amountCents)}`}
        </button>
        <BackLink />
      </form>
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-sm dark:border-gray-700 dark:bg-gray-800">{children}</div>;
}

function BackLink() {
  return (
    <div className="mt-4 text-center">
      <Link href="/credits" className="text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">← Back to credits</Link>
    </div>
  );
}
