import type { Evidence, Finding } from '@/lib/researcher/types';

const HOW: Partial<Record<Evidence['kind'], string>> = {
  transcription: 'read from an image by AI',
  excerpt: 'seen only as a search excerpt',
};

/** The words a claim rests on, where they are, and what the second reader made of them. */
export function EvidenceView({ finding }: { finding: Finding }) {
  return (
    <div className="space-y-3 text-sm">
      {finding.evidence.map((e, i) => (
        <figure key={i} className="border-l-2 border-emerald-600/40 pl-3">
          <blockquote className="font-serif text-[15px] leading-relaxed text-gray-800 dark:text-gray-200">“{e.quote}”</blockquote>
          {e.translation && <p className="mt-1 leading-relaxed text-gray-600 dark:text-gray-300">In English: {e.translation}</p>}
          <figcaption className="mt-1 text-xs text-gray-500 dark:text-gray-400">
            <a href={e.url} target="_blank" rel="noreferrer" className="text-emerald-700 underline dark:text-emerald-400">{e.title || e.site}</a>
            {`, ${e.site}`}{HOW[e.kind] ? ` (${HOW[e.kind]})` : ''}
          </figcaption>
        </figure>
      ))}
      <p className="leading-relaxed text-gray-600 dark:text-gray-300">{finding.why}</p>
      {finding.check && <p className="leading-relaxed text-gray-600 dark:text-gray-300"><span className="font-medium text-gray-800 dark:text-gray-100">Second check:</span> {finding.check}</p>}
    </div>
  );
}
