'use client';

import { useEffect, useRef, useState } from 'react';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import type { Stripe } from '@stripe/stripe-js';
// The default entry injects Stripe.js on import; `pure` waits for loadStripe() (as BotMuseum does).
import { loadStripe } from '@stripe/stripe-js/pure';
import { formatUsd } from '@/lib/credits/config';
import { authFetch, readApi } from '@/lib/api/authFetch';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';

function newAttemptId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

const NOT_LOADED = 'The secure payment form could not be loaded. Check your connection or ad blocker, then try again.';

const stripePromises = new Map<string, Promise<Stripe | null>>();
function stripeFor(key: string) {
  if (!stripePromises.has(key)) {
    const loading = loadStripe(key);
    // A failed load must not be remembered, or trying again could never work.
    loading.catch(() => stripePromises.delete(key));
    stripePromises.set(key, loading);
  }
  return stripePromises.get(key)!;
}

interface PayFormProps {
  publishableKey: string;
  amountCents: number;
  testMode: boolean;
  /** Where to continue if the bank or wallet takes the buyer to another page first. */
  returnTo: string;
  /** Stripe took the payment. The server still has to confirm it. */
  onPaid: (paymentIntentId: string) => void;
  onBusy?: (busy: boolean) => void;
}

/** Card, wallet, or bank payment for one credit pack with Stripe Elements (after BotMuseum's PaymentCheckoutPage). */
export function PayForm(props: PayFormProps) {
  const [stripe, setStripe] = useState<Stripe | null>(null);
  const [failed, setFailed] = useState(false);
  const { publishableKey, amountCents } = props;
  useEffect(() => {
    let gone = false;
    stripeFor(publishableKey).then((s) => { if (!gone) { if (s) setStripe(s); else setFailed(true); } }, () => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [publishableKey]);
  if (failed) return <Problem text={NOT_LOADED} />;
  if (!stripe) return <Loading />;
  return (
    <Elements stripe={stripe} options={{ mode: 'payment', amount: amountCents, currency: 'usd', appearance: { theme: 'stripe', variables: { colorPrimary: '#047857', borderRadius: '10px' } } }}>
      <Form {...props} />
    </Elements>
  );
}

function Form({ amountCents, testMode, returnTo, onPaid, onBusy }: PayFormProps) {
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
    onBusy?.(true);
    setPaymentError(null);
    try {
      const { error: submitError } = await elements.submit();
      if (submitError) {
        setPaymentError(submitError.message ?? 'The payment did not go through.');
        return;
      }
      const { error, paymentIntent } = await stripe.confirmPayment({
        elements,
        clientSecret,
        confirmParams: { return_url: `${window.location.origin}/credits/success?amount=${amountCents}&return=${encodeURIComponent(returnTo)}` },
        redirect: 'if_required',
      });
      if (error) setPaymentError(error.message ?? 'The payment did not go through.');
      else if (paymentIntent) onPaid(paymentIntent.id);
    } catch {
      setPaymentError('The payment did not go through. Please try again.');
    } finally {
      setSubmitting(false);
      onBusy?.(false);
      submittingRef.current = false;
    }
  };

  if (initError) return <Problem text={initError} innerRef={errorRef} />;
  return (
    <form onSubmit={submit} className="space-y-4">
      {testMode && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
          Test mode: no money is taken. These credits work only on test sites, within the site’s monthly AI limit. Use card 4242 4242 4242 4242 with any future date.
        </p>
      )}
      {clientSecret ? (
        <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700">
          <PaymentElement options={{ layout: { type: 'tabs', defaultCollapsed: false } }} onLoadError={() => setInitError(NOT_LOADED)} />
        </div>
      ) : <Loading />}
      {paymentError && <Problem text={`${paymentError} Nothing was charged. Check your payment details and try again.`} innerRef={errorRef} />}
      <button
        type="submit"
        disabled={!stripe || !elements || !clientSecret || submitting}
        className="w-full rounded-full bg-emerald-700 py-3.5 text-base font-semibold text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {submitting ? 'Processing payment…' : `Pay ${formatUsd(amountCents)}`}
      </button>
      <p className="text-center text-sm text-gray-500 dark:text-gray-400">Secured by Stripe. OpenTree never sees your card number.</p>
    </form>
  );
}

const Loading = () => (
  <div className="flex flex-col items-center py-8" role="status">
    <LoadingSpinner size="md" />
    <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">Starting secure payment…</p>
  </div>
);

const Problem = ({ text, innerRef }: { text: string; innerRef?: React.Ref<HTMLDivElement> }) => (
  <div ref={innerRef} tabIndex={-1} role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-900 focus:outline-none dark:bg-red-950 dark:text-red-100">{text}</div>
);
