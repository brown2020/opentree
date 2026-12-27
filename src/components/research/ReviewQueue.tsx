'use client';

import { useState } from 'react';
import { sourceName } from '@/lib/research/drafts';
import type { Review, RunState } from '@/lib/research/journal';
import { resolveReview } from '@/lib/research/session';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import type { Person } from '@/lib/types';
import { birthYearOf } from '@/lib/tree/search';

/** Matches that are plausible but not certain. Nothing here is in the tree until the user says so. */
export function ReviewQueue({ treeId, run, index }: { treeId: string; run: RunState; index: FamilyIndex }) {
  const [busy, setBusy] = useState<string | null>(null);
  const reviews = run.reviews.filter((r) => index.byId.has(r.personId));
  if (reviews.length === 0) {
    return <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">Nothing to review. Uncertain matches wait here instead of going into your tree.</p>;
  }
  const answer = async (review: Review, accepted: boolean) => {
    setBusy(review.id);
    await resolveReview(treeId, review.id, accepted);
    setBusy(null);
  };
  return (
    <ul className="space-y-3">
      {reviews.map((r) => {
        const person = index.byId.get(r.personId)!;
        const same = r.kind === 'same';
        return (
          <li key={r.id} className="rounded-2xl border border-gray-200 p-4 dark:border-gray-700">
            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
              {same ? 'Is this the same person?' : `Was this the ${r.role ?? 'parent'} of ${nameOf(person)}?`}
            </p>
            <div className={`mt-3 grid gap-2 ${same ? 'grid-cols-2' : ''}`}>
              {same && <Card label="In your tree" name={nameOf(person)} detail={[birthYearOf(person) && `born ${birthYearOf(person)}`, person.birthPlace]} />}
              <Card label={sourceName(r.source)} name={r.name} detail={[r.life, r.place]} />
            </div>
            <p className="mt-3 text-sm leading-relaxed text-gray-600 dark:text-gray-300">{r.why}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <button type="button" disabled={busy !== null} onClick={() => void answer(r, true)} className="rounded-full bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800 disabled:opacity-50">
                {same ? 'Yes, same person' : 'Yes, add'}
              </button>
              <button type="button" disabled={busy !== null} onClick={() => void answer(r, false)} className="rounded-full border border-gray-300 px-4 py-2 font-medium text-gray-800 hover:bg-gray-100 disabled:opacity-50 dark:border-gray-600 dark:text-gray-100 dark:hover:bg-gray-700">
                No
              </button>
              <a href={r.url} target="_blank" rel="noreferrer" className="ml-auto text-emerald-700 underline dark:text-emerald-400">Open the source</a>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const nameOf = (p: Person) => `${p.firstName} ${p.lastName}`.trim();

function Card({ label, name, detail }: { label: string; name: string; detail: (string | number | false | null | undefined)[] }) {
  return (
    <div className="rounded-xl bg-gray-100 p-3 dark:bg-gray-900/60">
      <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
      <p className="font-serif text-lg leading-tight text-gray-900 dark:text-gray-100">{name}</p>
      <p className="mt-0.5 text-xs text-gray-600 dark:text-gray-300">{detail.filter(Boolean).join(' · ') || 'No dates'}</p>
    </div>
  );
}
