'use client';

import { useState, type ReactNode } from 'react';
import { TreeSearch } from '@/components/tree/TreeSearch';
import type { Person } from '@/lib/types';

interface StartPersonProps {
  name: string | null;
  persons: Person[];
  getLifespanLabel: (person: Person) => string;
  onChoose: (personId: string) => void;
  children?: ReactNode;
}

/** Who research starts from, with a way to pick someone else. */
export function StartPerson({ name, persons, getLifespanLabel, onChoose, children }: StartPersonProps) {
  const [choosing, setChoosing] = useState(false);
  return (
    <div className="mt-5 rounded-2xl border border-gray-200 p-4 dark:border-gray-700">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-gray-500 dark:text-gray-400">Start from</span>
        <button type="button" onClick={() => setChoosing(!choosing)} className="text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400">
          {choosing ? 'Cancel' : 'Change'}
        </button>
      </div>
      <p className="font-serif text-2xl text-gray-900 dark:text-gray-100">{name ?? 'Nobody yet'}</p>
      {choosing && (
        <div className="mt-3">
          <TreeSearch persons={persons} getLifespanLabel={getLifespanLabel} onSelectPerson={(id) => { onChoose(id); setChoosing(false); }} />
        </div>
      )}
      {children}
    </div>
  );
}
