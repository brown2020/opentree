'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { Person } from '@/lib/types';
import { displayGedcomDateString } from '@/lib/gedcom/date';
import { chartParents, childrenWith, pairKey, type FamilyIndex } from '@/lib/tree/familyIndex';

interface FamilyGroupViewProps {
  index: FamilyIndex;
  focusId: string;
  treeId: string;
  getLifespanLabel: (person: Person) => string;
  canViewFull: (person: Person) => boolean;
  onFocus: (id: string) => void;
}

const GENDER_BORDER: Record<Person['gender'], string> = {
  male: 'border-l-blue-500',
  female: 'border-l-pink-500',
  other: 'border-l-purple-500',
  unknown: 'border-l-gray-400',
};

function PersonTile({
  person,
  label,
  lifespan,
  treeId,
  onFocus,
  emphasis = false,
  badge,
}: {
  person: Person | undefined;
  label: string;
  lifespan?: string;
  treeId: string;
  onFocus: (id: string) => void;
  emphasis?: boolean;
  badge?: string;
}) {
  if (!person) {
    return (
      <div className="rounded-lg border border-dashed border-gray-300 p-3 text-sm text-gray-400 dark:border-gray-600">
        <div className="text-xs uppercase tracking-wide">{label}</div>
        Unknown
      </div>
    );
  }
  return (
    <div
      className={`group rounded-lg border border-l-4 border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-800 ${GENDER_BORDER[person.gender]} ${
        emphasis ? 'shadow-md ring-1 ring-emerald-200 dark:ring-emerald-800' : ''
      }`}
    >
      <div className="flex items-center justify-between text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
        <span>{label}</span>
        {badge && (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium normal-case text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
            {badge}
          </span>
        )}
      </div>
      <button
        type="button"
        onClick={() => onFocus(person.id)}
        className="mt-0.5 block text-left font-semibold text-gray-900 hover:text-emerald-600 dark:text-gray-100 dark:hover:text-emerald-400"
        title="Show this person's family"
      >
        {person.firstName} {person.lastName}
      </button>
      {lifespan && <div className="text-sm text-gray-500 dark:text-gray-400">{lifespan}</div>}
      <Link
        href={`/person/${person.id}?tree=${treeId}`}
        className="mt-1 inline-block text-xs text-emerald-600 hover:underline dark:text-emerald-400"
      >
        View profile
      </Link>
    </div>
  );
}

/**
 * Family group view: the focus person with each spouse, both sets of
 * parents, and the children of the selected marriage. Everything is a direct
 * lookup in the family index, so it renders instantly in any size tree.
 */
export function FamilyGroupView({
  index,
  focusId,
  treeId,
  getLifespanLabel,
  canViewFull,
  onFocus,
}: FamilyGroupViewProps) {
  const focus = index.byId.get(focusId);
  const spouses = index.spouses.get(focusId) ?? [];
  const [chosenSpouse, setChosenSpouse] = useState<{ focus: string; spouse: string | null } | null>(null);
  const spouseId =
    chosenSpouse && chosenSpouse.focus === focusId ? chosenSpouse.spouse : spouses[0] ?? null;
  if (!focus) return null;

  const spouse = spouseId ? index.byId.get(spouseId) : undefined;
  const [focusFather, focusMother] = chartParents(index, focusId);
  const [spouseFather, spouseMother] = spouseId ? chartParents(index, spouseId) : [null, null];
  const kids = childrenWith(index, focusId, spouseId);
  const otherKids = spouseId ? childrenWith(index, focusId, null) : [];
  const rel = spouseId ? index.spouseRel.get(pairKey(focusId, spouseId)) : undefined;
  const showMarriage = rel && canViewFull(focus) && (!spouse || canViewFull(spouse));
  const marriage = showMarriage
    ? [
        rel.marriageDateText ? displayGedcomDateString(rel.marriageDateText) : rel.marriageDate ? rel.marriageDate.toDate().toLocaleDateString() : '',
        rel.marriagePlace ?? '',
      ].filter(Boolean).join(' · ')
    : '';

  const pedigreeBadge = (childId: string) => {
    const links = (index.parents.get(childId) ?? []).filter((p) => p.id === focusId || p.id === spouseId);
    const special = links.find((l) => l.pedigree !== 'birth');
    return special ? special.pedigree.charAt(0).toUpperCase() + special.pedigree.slice(1) : undefined;
  };

  const tile = (id: string | null, label: string, extra?: { emphasis?: boolean; badge?: string }) => {
    const person = id ? index.byId.get(id) : undefined;
    return (
      <PersonTile
        person={person}
        label={label}
        lifespan={person ? getLifespanLabel(person) : undefined}
        treeId={treeId}
        onFocus={onFocus}
        {...extra}
      />
    );
  };

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <section aria-label="Parents" className="grid gap-4 sm:grid-cols-2">
          <div className="grid grid-cols-2 gap-2">
            {tile(focusFather, 'Father')}
            {tile(focusMother, 'Mother')}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {tile(spouseFather, "Spouse's father")}
            {tile(spouseMother, "Spouse's mother")}
          </div>
        </section>

        <section aria-label="Couple" className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-4 dark:border-emerald-900/50 dark:bg-emerald-900/10">
          <div className="grid gap-4 sm:grid-cols-2">
            {tile(focusId, 'Focus person', { emphasis: true })}
            {spouse ? tile(spouse.id, 'Spouse', { emphasis: true }) : (
              <div className="flex items-center rounded-lg border border-dashed border-gray-300 p-3 text-sm text-gray-500 dark:border-gray-600 dark:text-gray-400">
                No spouse recorded
              </div>
            )}
          </div>
          {marriage && (
            <p className="mt-3 text-center text-sm text-gray-600 dark:text-gray-300">Married {marriage}</p>
          )}
          {spouses.length > 1 && (
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-sm">
              <span className="text-gray-500 dark:text-gray-400">Spouses:</span>
              {spouses.map((id) => {
                const s = index.byId.get(id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setChosenSpouse({ focus: focusId, spouse: id })}
                    className={`rounded-full px-3 py-1 ${
                      id === spouseId
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-200 dark:ring-gray-700'
                    }`}
                  >
                    {s ? `${s.firstName} ${s.lastName}` : 'Unknown'}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section aria-label="Children">
          <h3 className="mb-2 text-sm font-semibold text-gray-700 dark:text-gray-300">
            Children {spouse ? `with ${spouse.firstName}` : ''} ({kids.length})
          </h3>
          {kids.length === 0 ? (
            <p className="text-sm italic text-gray-400">No children recorded</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {kids.map((id) => (
                <div key={id}>{tile(id, index.byId.get(id)?.gender === 'female' ? 'Daughter' : index.byId.get(id)?.gender === 'male' ? 'Son' : 'Child', { badge: pedigreeBadge(id) })}</div>
              ))}
            </div>
          )}
          {otherKids.length > 0 && (
            <>
              <h3 className="mb-2 mt-4 text-sm font-semibold text-gray-700 dark:text-gray-300">
                Children with no other parent recorded ({otherKids.length})
              </h3>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {otherKids.map((id) => (
                  <div key={id}>{tile(id, 'Child')}</div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
