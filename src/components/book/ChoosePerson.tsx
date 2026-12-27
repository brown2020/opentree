import { PersonPicker } from '@/components/intake/PersonPicker';
import type { Person } from '@/lib/types';

/** A few likely people as large rows, and a search for anyone else. */
export function ChoosePerson({ likely, persons, getLifespanLabel, onChoose }: { likely: Person[]; persons: Person[]; getLifespanLabel: (person: Person) => string; onChoose: (id: string) => void }) {
  return (
    <>
      <ul className="border-b border-gray-200 dark:border-gray-700">
        {likely.map((p) => (
          <li key={p.id} className="border-t border-gray-200 dark:border-gray-700">
            <button type="button" onClick={() => onChoose(p.id)} className="flex min-h-16 w-full items-center justify-between gap-4 py-3 text-left font-serif text-2xl text-gray-900 hover:text-emerald-800 dark:text-gray-100 dark:hover:text-emerald-300">
              {`${p.firstName} ${p.lastName}`.trim()}<span className="shrink-0 text-lg text-gray-600 tabular-nums dark:text-gray-400">{getLifespanLabel(p)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-4"><PersonPicker label="Someone else" persons={persons} getLifespanLabel={getLifespanLabel} onChoose={onChoose} /></div>
    </>
  );
}
