'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { Person } from '@/lib/types';
import { prepareSearch, searchPeople, type PeopleSearchCriteria } from '@/lib/tree/search';

const PAGE_SIZE = 100;

interface PeopleSearchViewProps {
  persons: Person[];
  treeId: string;
  criteria: PeopleSearchCriteria;
  onCriteriaChange: (criteria: PeopleSearchCriteria) => void;
  getLifespanLabel: (person: Person) => string;
  onShowInTree: (id: string) => void;
  onAddRelationship?: (person: Person) => void;
  onDeletePerson?: (id: string) => void;
}

const inputClass =
  'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100';

function yearValue(value: string): number | null {
  const n = Number(value);
  return value.trim() && Number.isFinite(n) ? n : null;
}

/** Search people by name, dates, places, gender, and living status. */
export function PeopleSearchView({
  persons,
  treeId,
  criteria,
  onCriteriaChange,
  getLifespanLabel,
  onShowInTree,
  onAddRelationship,
  onDeletePerson,
}: PeopleSearchViewProps) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const prepared = useMemo(() => prepareSearch(persons), [persons]);
  const results = useMemo(() => searchPeople(prepared, criteria), [prepared, criteria]);
  const update = (patch: Partial<PeopleSearchCriteria>) => {
    setLimit(PAGE_SIZE);
    onCriteriaChange({ ...criteria, ...patch });
  };
  const hasFilters = Object.values(criteria).some((v) => v !== undefined && v !== null && v !== '' && v !== 'any' && v !== false);

  return (
    <div className="flex h-full flex-col">
      <form
        className="grid gap-3 border-b border-gray-200 p-4 sm:grid-cols-2 lg:grid-cols-6 dark:border-gray-700"
        onSubmit={(e) => e.preventDefault()}
        role="search"
        aria-label="Search people"
      >
        <div className="lg:col-span-2">
          <label htmlFor="ps-name" className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">Name</label>
          <input id="ps-name" className={inputClass} placeholder="e.g. John Brown" value={criteria.name ?? ''} onChange={(e) => update({ name: e.target.value, surname: undefined })} />
          <label className="mt-1 flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
            <input type="checkbox" checked={!!criteria.soundsLike} onChange={(e) => update({ soundsLike: e.target.checked })} />
            Include similar-sounding names (Smith ≈ Smyth)
          </label>
        </div>
        <div>
          <span className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">Born between</span>
          <div className="flex gap-1">
            <input aria-label="Born from year" className={inputClass} inputMode="numeric" placeholder="1800" value={criteria.birthFrom ?? ''} onChange={(e) => update({ birthFrom: yearValue(e.target.value) })} />
            <input aria-label="Born to year" className={inputClass} inputMode="numeric" placeholder="1900" value={criteria.birthTo ?? ''} onChange={(e) => update({ birthTo: yearValue(e.target.value) })} />
          </div>
        </div>
        <div>
          <span className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">Died between</span>
          <div className="flex gap-1">
            <input aria-label="Died from year" className={inputClass} inputMode="numeric" placeholder="1850" value={criteria.deathFrom ?? ''} onChange={(e) => update({ deathFrom: yearValue(e.target.value) })} />
            <input aria-label="Died to year" className={inputClass} inputMode="numeric" placeholder="1950" value={criteria.deathTo ?? ''} onChange={(e) => update({ deathTo: yearValue(e.target.value) })} />
          </div>
        </div>
        <div>
          <label htmlFor="ps-place" className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">Any place</label>
          <input id="ps-place" className={inputClass} placeholder="e.g. Cork" value={criteria.place ?? ''} onChange={(e) => update({ place: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-1">
          <div>
            <label htmlFor="ps-gender" className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">Gender</label>
            <select id="ps-gender" className={inputClass} value={criteria.gender ?? 'any'} onChange={(e) => update({ gender: e.target.value as PeopleSearchCriteria['gender'] })}>
              <option value="any">Any</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="unknown">Unknown</option>
            </select>
          </div>
          <div>
            <label htmlFor="ps-status" className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">Status</label>
            <select id="ps-status" className={inputClass} value={criteria.status ?? 'any'} onChange={(e) => update({ status: e.target.value as PeopleSearchCriteria['status'] })}>
              <option value="any">Any</option>
              <option value="living">Living</option>
              <option value="deceased">Deceased</option>
            </select>
          </div>
        </div>
      </form>

      <div className="flex items-center justify-between px-4 py-2 text-sm text-gray-500 dark:text-gray-400">
        <span>
          {results.length.toLocaleString()} of {persons.length.toLocaleString()} people
          {criteria.surname && (
            <> with surname <strong className="text-gray-900 dark:text-gray-100">{criteria.surname}</strong></>
          )}
        </span>
        {hasFilters && (
          <button type="button" onClick={() => onCriteriaChange({})} className="text-emerald-600 hover:underline dark:text-emerald-400">
            Clear filters
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-gray-50 text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-900 dark:text-gray-400">
            <tr>
              <th className="px-4 py-2 font-medium">Name</th>
              <th className="px-4 py-2 font-medium">Lifespan</th>
              <th className="hidden px-4 py-2 font-medium md:table-cell">Birthplace</th>
              <th className="px-4 py-2 font-medium"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
            {results.slice(0, limit).map((p) => (
              <tr key={p.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/40">
                <td className="px-4 py-2">
                  <Link href={`/person/${p.id}?tree=${treeId}`} className="font-medium text-gray-900 hover:text-emerald-600 dark:text-gray-100 dark:hover:text-emerald-400">
                    {p.lastName}, {[p.firstName, p.middleName].filter(Boolean).join(' ')}
                  </Link>
                </td>
                <td className="px-4 py-2 text-gray-500 dark:text-gray-400">{getLifespanLabel(p)}</td>
                <td className="hidden max-w-xs truncate px-4 py-2 text-gray-500 md:table-cell dark:text-gray-400">{p.birthPlace}</td>
                <td className="whitespace-nowrap px-4 py-2 text-right">
                  <button type="button" onClick={() => onShowInTree(p.id)} className="text-xs text-emerald-600 hover:underline dark:text-emerald-400">
                    Show in tree
                  </button>
                  {onAddRelationship && (
                    <button type="button" onClick={() => onAddRelationship(p)} className="ml-3 text-xs text-gray-500 hover:underline dark:text-gray-400">
                      Link
                    </button>
                  )}
                  {onDeletePerson && (
                    <button
                      type="button"
                      onClick={() => onDeletePerson(p.id)}
                      className="ml-3 text-xs text-red-600 hover:underline dark:text-red-400"
                    >
                      Delete
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {results.length > limit && (
          <div className="p-4 text-center">
            <button type="button" onClick={() => setLimit((l) => l + PAGE_SIZE * 2)} className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700">
              Show more ({(results.length - limit).toLocaleString()} remaining)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
