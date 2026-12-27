'use client';

import { useState } from 'react';
import { TreeSearch } from '@/components/tree/TreeSearch';
import type { Person } from '@/lib/types';

interface PersonPickerProps { label: string; persons: Person[]; getLifespanLabel: (person: Person) => string; onChoose: (id: string) => void }

/** A small button that turns into a search of the tree. */
export function PersonPicker({ label, persons, getLifespanLabel, onChoose }: PersonPickerProps) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="min-h-11 text-[15px] font-medium text-emerald-700 hover:underline dark:text-emerald-400">{label}</button>;
  return (
    <div className="flex w-full max-w-sm items-center gap-3">
      <div className="flex-1"><TreeSearch persons={persons} getLifespanLabel={getLifespanLabel} onSelectPerson={(id) => { onChoose(id); setOpen(false); }} /></div>
      <button type="button" onClick={() => setOpen(false)} className="min-h-11 text-sm text-gray-600 hover:underline dark:text-gray-300">Cancel</button>
    </div>
  );
}
