'use client';

import { useState } from 'react';
import type { SourceStatus } from '@/lib/research/types';

const STATE: Record<SourceStatus['state'], { label: string; dot: string }> = {
  ready: { label: 'On', dot: 'bg-emerald-500' },
  connect: { label: 'Sign in needed', dot: 'bg-amber-500' },
  'needs-setup': { label: 'Not set up', dot: 'bg-gray-400' },
  unavailable: { label: 'Not answering', dot: 'bg-red-500' },
};

/** What each source provides and whether it really works right now. */
export function SourceList({ sources, onConnect }: { sources: SourceStatus[] | null; onConnect: () => Promise<string | null> }) {
  const [error, setError] = useState<string | null>(null);
  if (!sources) return <p role="status" className="text-sm text-gray-500">Checking sources…</p>;
  if (sources.length === 0) return <p className="text-sm text-gray-500">The sources could not be checked. Research may still work.</p>;
  return (
    <ul className="divide-y divide-gray-100 dark:divide-gray-700">
      {sources.map((s) => (
        <li key={s.id} className="py-2.5 text-sm">
          <div className="flex items-center gap-2">
            <a href={s.url} target="_blank" rel="noreferrer" className="font-medium text-gray-900 hover:underline dark:text-gray-100">{s.name}</a>
            <span className="ml-auto flex items-center gap-1.5 whitespace-nowrap text-xs text-gray-600 dark:text-gray-300">
              <span className={`size-2 rounded-full ${STATE[s.state].dot}`} aria-hidden /> {STATE[s.state].label}
            </span>
          </div>
          <p className="text-gray-500 dark:text-gray-400">{s.provides}</p>
          {s.detail && <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{s.detail}</p>}
          {s.state === 'connect' && (
            <button type="button" onClick={async () => setError(await onConnect())} className="mt-2 rounded-full border border-gray-300 px-4 py-1.5 font-medium text-gray-800 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-100 dark:hover:bg-gray-700">
              Sign in to FamilySearch
            </button>
          )}
        </li>
      ))}
      {error && <li role="alert" className="py-2 text-sm text-red-700 dark:text-red-300">{error}</li>}
    </ul>
  );
}
