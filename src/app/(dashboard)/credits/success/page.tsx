'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { ConfirmationPanel } from '@/components/credits/ConfirmationPanel';

function Success() {
  const params = useSearchParams();
  return <ConfirmationPanel paymentIntentId={params?.get('payment_intent') ?? ''} redirectStatus={params?.get('redirect_status') ?? null} returnTo={params?.get('return') ?? null} />;
}

export default function SuccessRoute() {
  return (
    <Suspense fallback={null}>
      <Success />
    </Suspense>
  );
}
