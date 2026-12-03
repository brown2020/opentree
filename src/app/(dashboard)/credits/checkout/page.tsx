'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { CheckoutPanel } from '@/components/credits/CheckoutPanel';

function Checkout() {
  const amount = Number.parseInt(useSearchParams()?.get('amount') ?? '', 10);
  return <CheckoutPanel amountCents={Number.isFinite(amount) ? amount : 0} />;
}

export default function CheckoutRoute() {
  return (
    <Suspense fallback={null}>
      <Checkout />
    </Suspense>
  );
}
