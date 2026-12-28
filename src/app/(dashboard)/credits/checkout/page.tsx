'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { CheckoutPanel } from '@/components/credits/CheckoutPanel';

function Checkout() {
  const params = useSearchParams();
  const amount = Number.parseInt(params?.get('amount') ?? '', 10);
  return <CheckoutPanel amountCents={Number.isFinite(amount) ? amount : 0} returnTo={params?.get('return') ?? null} />;
}

export default function CheckoutRoute() {
  return (
    <Suspense fallback={null}>
      <Checkout />
    </Suspense>
  );
}
