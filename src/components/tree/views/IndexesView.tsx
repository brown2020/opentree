'use client';

import { useMemo, useState } from 'react';
import type { Person } from '@/lib/types';
import { placeIndex, surnameIndex } from '@/lib/tree/search';

interface IndexesViewProps {
  persons: Person[];
  onSurname: (surname: string) => void;
  onPlace: (place: string) => void;
}

/** Surname and place indexes; clicking an entry opens the matching people. */
export function IndexesView({ persons, onSurname, onPlace }: IndexesViewProps) {
  const [tab, setTab] = useState<'surnames' | 'places'>('surnames');
  const [letter, setLetter] = useState<string | null>(null);
  const [openRegion, setOpenRegion] = useState<string | null>(null);
  const surnames = useMemo(() => surnameIndex(persons), [persons]);
  const regions = useMemo(() => placeIndex(persons), [persons]);
  const letters = useMemo(
    () => [...new Set(surnames.map((s) => s.surname.charAt(0).toUpperCase()))].sort(),
    [surnames]
  );
  const shown = letter ? surnames.filter((s) => s.surname.toUpperCase().startsWith(letter)) : surnames;

  const tabClass = (active: boolean) =>
    `border-b-2 px-4 py-2 text-sm font-medium ${
      active
        ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
        : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
    }`;

  return (
    <div className="flex h-full flex-col">
      <div className="flex border-b border-gray-200 px-2 dark:border-gray-700">
        <button type="button" className={tabClass(tab === 'surnames')} onClick={() => setTab('surnames')}>
          Surnames ({surnames.length})
        </button>
        <button type="button" className={tabClass(tab === 'places')} onClick={() => setTab('places')}>
          Places ({regions.reduce((n, r) => n + r.places.length, 0)})
        </button>
      </div>

      {tab === 'surnames' ? (
        <div className="flex-1 overflow-y-auto p-4">
          <div className="mb-4 flex flex-wrap gap-1" role="group" aria-label="Filter surnames by letter">
            <button type="button" onClick={() => setLetter(null)} className={`rounded px-2 py-1 text-xs ${letter === null ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200'}`}>
              All
            </button>
            {letters.map((l) => (
              <button key={l} type="button" onClick={() => setLetter(l)} className={`rounded px-2 py-1 text-xs ${letter === l ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200'}`}>
                {l}
              </button>
            ))}
          </div>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((s) => (
              <li key={s.surname}>
                <button
                  type="button"
                  onClick={() => onSurname(s.surname)}
                  className="flex w-full items-center justify-between rounded-lg border border-gray-200 px-3 py-2 text-left hover:border-emerald-300 hover:bg-emerald-50 dark:border-gray-700 dark:hover:border-emerald-700 dark:hover:bg-emerald-900/20"
                >
                  <span>
                    <span className="font-medium text-gray-900 dark:text-gray-100">{s.surname}</span>
                    {s.earliest !== null && (
                      <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">
                        {s.earliest}–{s.latest}
                      </span>
                    )}
                  </span>
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600 dark:bg-gray-700 dark:text-gray-300">
                    {s.count}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-4">
          <ul className="space-y-2">
            {regions.map((r) => (
              <li key={r.region} className="rounded-lg border border-gray-200 dark:border-gray-700">
                <button
                  type="button"
                  aria-expanded={openRegion === r.region}
                  onClick={() => setOpenRegion(openRegion === r.region ? null : r.region)}
                  className="flex w-full items-center justify-between px-4 py-2 text-left"
                >
                  <span className="font-medium text-gray-900 dark:text-gray-100">{r.region}</span>
                  <span className="text-sm text-gray-500 dark:text-gray-400">
                    {r.places.length} {r.places.length === 1 ? 'place' : 'places'} · {r.count} {r.count === 1 ? 'mention' : 'mentions'}
                  </span>
                </button>
                {openRegion === r.region && (
                  <ul className="divide-y divide-gray-100 border-t border-gray-100 dark:divide-gray-700 dark:border-gray-700">
                    {r.places.map((p) => (
                      <li key={p.place}>
                        <button
                          type="button"
                          onClick={() => onPlace(p.place)}
                          className="flex w-full items-center justify-between px-4 py-1.5 text-left text-sm hover:bg-emerald-50 dark:hover:bg-emerald-900/20"
                        >
                          <span className="text-gray-700 dark:text-gray-200">{p.place}</span>
                          <span className="text-xs text-gray-500 dark:text-gray-400">{p.count}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
