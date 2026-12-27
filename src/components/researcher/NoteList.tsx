import type { PersonNote } from '@/lib/researcher/journal';
import type { FamilyIndex } from '@/lib/tree/familyIndex';

/** What the researcher concluded about each person, including where it got stuck. */
export function NoteList({ notes, index, onShowPerson }: { notes: PersonNote[]; index: FamilyIndex; onShowPerson: (id: string) => void }) {
  if (notes.length === 0) return <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">Notes appear here when the researcher is done with someone.</p>;
  return (
    <ul className="divide-y divide-gray-100 dark:divide-gray-700">
      {notes.map((n) => (
        <li key={n.at} className="py-3.5 text-sm">
          <p className="flex items-baseline justify-between gap-3">
            {index.byId.has(n.personId)
              ? <button type="button" onClick={() => onShowPerson(n.personId)} className="text-left font-medium text-gray-900 hover:underline dark:text-gray-100">{n.name}</button>
              : <span className="font-medium text-gray-900 dark:text-gray-100">{n.name}</span>}
            {n.stalled && <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">Stuck for now</span>}
          </p>
          <p className="mt-1 leading-relaxed text-gray-600 dark:text-gray-300">{n.text}</p>
        </li>
      ))}
    </ul>
  );
}
