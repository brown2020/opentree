'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { closeResearch, resumeMarked, useResearchStore } from '@/lib/research/session';
import { isActive } from '@/lib/researcher/journal';
import { closeResearcher, useResearcherStore } from '@/lib/researcher/session';
import { useAuth } from '@/lib/hooks/useAuth';

/** Keeps research going across pages, and shows it on pages other than the tree itself. */
export function ResearchProvider() {
  const { user } = useAuth();
  const uid = user?.uid;
  const pathname = usePathname() ?? '';
  const views = useResearchStore((s) => s.views);
  const aiViews = useResearcherStore((s) => s.views);

  useEffect(() => {
    if (!uid) return;
    void resumeMarked(uid);
    return () => { closeResearch(); closeResearcher(); };
  }, [uid]);

  const away = (id: string) => pathname !== `/tree/${id}`;
  const ai = Object.entries(aiViews).find(([id, v]) => isActive(v.data?.view) && away(id));
  const free = Object.entries(views).find(([id, v]) => v.phase === 'running' && away(id));
  const treeId = ai?.[0] ?? free?.[0];
  if (!treeId) return null;
  const found = (ai ? ai[1].data?.run?.adds.length : free?.[1].state?.latest?.adds.length) ?? 0;
  return (
    <Link
      href={`/tree/${treeId}`}
      className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-full bg-gray-900 px-5 py-3 text-sm font-medium text-white shadow-xl hover:bg-gray-800 dark:bg-gray-100 dark:text-gray-900"
    >
      <LiveDot />
      Growing your tree
      <span className="tabular-nums opacity-70">{found} found</span>
    </Link>
  );
}

export function LiveDot() {
  return (
    <span className="relative flex size-2.5" aria-hidden>
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:animate-none" />
      <span className="relative inline-flex size-2.5 rounded-full bg-emerald-500" />
    </span>
  );
}
