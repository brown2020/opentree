'use client';

import { shortfall } from '@/lib/credits/shortfall';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import { useOfferStore, type Offer } from '@/lib/stores/offerStore';

/** Shown only when someone has too few credits for what is in front of them. */
export function CreditsHint({ need, returnTo, onOpen, className = '' }: Offer & { need: number; onOpen?: () => void; className?: string }) {
  const summary = useCreditsStore((s) => s.summary);
  const open = useOfferStore((s) => s.open);
  const short = summary && shortfall(summary, need);
  if (!short) return null;
  return (
    <div role="status" className={`flex flex-wrap items-center justify-between gap-x-5 gap-y-3 rounded-2xl bg-amber-50 px-4 py-3.5 text-[15px] leading-relaxed text-amber-950 dark:bg-amber-950/40 dark:text-amber-100 ${className}`}>
      <p className="min-w-[14rem] flex-1">
        {short.message}
      </p>
      {short.buy && <button type="button" onClick={() => { onOpen?.(); open({ need, returnTo }); }} className="min-h-11 shrink-0 rounded-full bg-emerald-700 px-5 font-semibold text-white hover:bg-emerald-800">Get credits</button>}
    </div>
  );
}
