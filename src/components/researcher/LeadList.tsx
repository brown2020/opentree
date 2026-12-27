'use client';

import { useState } from 'react';
import { findingLife, findingName } from '@/lib/researcher/findings';
import type { Lead } from '@/lib/researcher/journal';
import { resolveLead } from '@/lib/researcher/session';
import { displayGedcomDateString } from '@/lib/gedcom/date';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import { EvidenceView } from './EvidenceView';

const GROUPS = [
  { grade: 'probable', title: 'Probable', hint: 'The sources point this way, but something is still open.' },
  { grade: 'possible', title: 'Possible', hint: 'Worth looking into. Do not rely on it yet.' },
] as const;

/** Leads are never in the tree. They stay here until someone in the family decides. */
export function LeadList({ treeId, leads, index }: { treeId: string; leads: Lead[]; index: FamilyIndex }) {
  const [busy, setBusy] = useState<string | null>(null);
  const open = leads.filter((l) => index.byId.has(l.finding.subjectId));
  if (open.length === 0) {
    return <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">No open leads. Anything that is not certain waits here instead of going into your tree.</p>;
  }
  const answer = async (lead: Lead, accepted: boolean) => {
    setBusy(lead.finding.id);
    await resolveLead(treeId, lead, accepted);
    setBusy(null);
  };
  return (
    <div className="space-y-6">
      {GROUPS.map(({ grade, title, hint }) => {
        const group = open.filter((l) => l.finding.grade === grade);
        if (group.length === 0) return null;
        return (
          <section key={grade} aria-label={`${title} leads`}>
            <h3 className="font-serif text-lg text-gray-900 dark:text-gray-100">{title} <span className="text-gray-500 dark:text-gray-400">{group.length}</span></h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">{hint}</p>
            <ul className="mt-3 space-y-3">
              {group.map((lead) => {
                const f = lead.finding;
                const facts = f.facts.map((x) => [x.value, displayGedcomDateString(x.date), x.place].filter(Boolean).join(', ')).filter(Boolean);
                return (
                  <li key={f.id} className="rounded-2xl border border-dashed border-gray-300 p-4 dark:border-gray-600">
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      {f.relation ? `Was this the ${f.relation === 'spouse' ? 'husband or wife' : f.relation} of ${f.subjectName}?` : `Is this about ${f.subjectName}?`}
                    </p>
                    <p className="font-serif text-xl text-gray-900 dark:text-gray-100">{f.relation ? findingName(f) : facts.slice(0, 2).join('; ')}</p>
                    {f.relation && <p className="text-sm text-gray-600 dark:text-gray-300">{[findingLife(f), f.person?.birthPlace].filter(Boolean).join(' · ') || 'No dates'}</p>}
                    {f.conflicts.length > 0 && (
                      <ul className="mt-3 space-y-1 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
                        {f.conflicts.map((c) => <li key={c}>{c}</li>)}
                      </ul>
                    )}
                    <details className="mt-3" open={group.length === 1}>
                      <summary className="w-fit cursor-pointer text-sm text-emerald-700 hover:underline dark:text-emerald-400">What it rests on</summary>
                      <div className="mt-2.5"><EvidenceView finding={f} /></div>
                    </details>
                    {f.needs && <p className="mt-3 text-sm leading-relaxed text-gray-600 dark:text-gray-300"><span className="font-medium text-gray-800 dark:text-gray-100">Would settle it:</span> {f.needs}</p>}
                    <div className="mt-4 flex flex-wrap gap-2 text-sm">
                      <button type="button" disabled={busy !== null} onClick={() => void answer(lead, true)} className="rounded-full bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800 disabled:opacity-50">
                        {busy === f.id ? 'Saving…' : 'Add to the tree'}
                      </button>
                      <button type="button" disabled={busy !== null} onClick={() => void answer(lead, false)} className="rounded-full border border-gray-300 px-4 py-2 font-medium text-gray-800 hover:bg-gray-100 disabled:opacity-50 dark:border-gray-600 dark:text-gray-100 dark:hover:bg-gray-700">
                        Dismiss
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
