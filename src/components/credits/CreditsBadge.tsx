'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuthStore } from '@/lib/stores/authStore';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import { useOfferStore } from '@/lib/stores/offerStore';

/** Header pill with the user's credit balance, linking to the credits page. */
export function CreditsBadge() {
  const pathname = usePathname();
  const uid = useAuthStore((s) => s.user?.uid);
  const summary = useCreditsStore((s) => s.summary);
  const refresh = useCreditsStore((s) => s.refresh);
  const reset = useCreditsStore((s) => s.reset);

  useEffect(() => {
    if (uid) void refresh();
    else reset();
  }, [uid, refresh, reset]);

  if (!uid || !summary) return null;
  const low = summary.usable < Math.max(summary.costs.ask, summary.costs.research, summary.costs.story);
  return (
    <Link
      href="/credits"
      onClick={(e) => { if (low && !pathname?.startsWith('/credits')) { e.preventDefault(); useOfferStore.getState().open(); } }}
      className={`mr-2 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium transition-colors ${
        low
          ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-300'
          : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:bg-gray-700/50 dark:text-gray-200 dark:hover:bg-gray-700'
      }`}
      title="AI credits, for research, photos, papers, and books"
      aria-label={`${summary.balance.toLocaleString('en-US')} AI credits. Buy more credits`}
    >
      <svg className="h-4 w-4 text-amber-500" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z" />
      </svg>
      <span className="tabular-nums">{summary.balance.toLocaleString('en-US')}</span>
      <span className="hidden sm:inline">credits</span>
    </Link>
  );
}
