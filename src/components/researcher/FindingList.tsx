import { gedcomDateStringYear, displayGedcomDateString } from '@/lib/gedcom/date';
import { findingLife, findingLine } from '@/lib/researcher/findings';
import type { SavedFinding } from '@/lib/researcher/journal';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import { EvidenceView } from './EvidenceView';

const SHOWN = 100;

/** What went into the tree, newest first, each with the words it rests on. */
export function FindingList({ findings, index, running, onShowPerson }: { findings: SavedFinding[]; index: FamilyIndex; running: boolean; onShowPerson: (id: string) => void }) {
  if (findings.length === 0) {
    return <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">{running ? 'The first finds will appear here.' : 'Nothing was certain enough to add.'}</p>;
  }
  return (
    <ol className="divide-y divide-gray-100 dark:divide-gray-700">
      {findings.slice(0, SHOWN).map(({ finding, personId }) => {
        const life = findingLife(finding);
        const details = finding.facts.map((f) => [f.value, displayGedcomDateString(f.date), f.place].filter(Boolean).join(', ')).filter(Boolean);
        return (
          <li key={finding.id} className="py-3.5 motion-safe:animate-[rise_.35s_ease-out]">
            {index.byId.has(personId) ? (
              <button type="button" onClick={() => onShowPerson(personId)} className="text-left font-medium text-gray-900 hover:underline dark:text-gray-100">{findingLine(finding)}</button>
            ) : (
              <p className="font-medium text-gray-900 dark:text-gray-100">{findingLine(finding)}</p>
            )}
            <p className="text-sm text-gray-500 dark:text-gray-400">{finding.relation ? [life, finding.person?.birthPlace].filter(Boolean).join(' · ') || 'No dates yet' : details.slice(0, 2).join('; ')}</p>
            <details className="mt-1.5">
              <summary className="w-fit cursor-pointer text-sm text-emerald-700 hover:underline dark:text-emerald-400">How we know</summary>
              <div className="mt-2.5"><EvidenceView finding={finding} /></div>
            </details>
          </li>
        );
      })}
      {findings.length > SHOWN && <li className="py-3 text-center text-xs text-gray-500">Showing the latest {SHOWN} of {findings.length.toLocaleString()}. Everything is in the tree.</li>}
    </ol>
  );
}

export const earliestYear = (findings: SavedFinding[]) => findings.reduce<number | null>((min, { finding }) => {
  const year = gedcomDateStringYear(finding.person?.birthDate) ?? gedcomDateStringYear(finding.person?.deathDate);
  return year === null || year === undefined || (min !== null && min <= year) ? min : year;
}, null);
