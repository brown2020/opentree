'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Modal } from '@/components/ui/Modal';
import type { Person, Relationship } from '@/lib/types';
import { describeRelationship } from '@/lib/utils/relationshipCalculator';
import { buildFamilyIndex, type FamilyIndex } from '@/lib/tree/familyIndex';
import { edgeWord, explainPath, findRelationshipPath, type PathStep } from '@/lib/tree/relationshipPath';
import { prepareSearch, searchPeople } from '@/lib/tree/search';

interface RelationshipCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  persons: Person[];
  relationships: Relationship[];
  index?: FamilyIndex;
  /** Pre-selected as the second person ("…of me"). */
  homeId?: string | null;
  /** Pre-selected as the first person, e.g. the person selected in a chart. */
  initialPersonId?: string | null;
  treeId?: string;
  getLifespanLabel?: (person: Person) => string;
}

const fullName = (p: Person | undefined) => (p ? `${p.firstName} ${p.lastName}`.trim() : '');

export function RelationshipCalculatorModal({
  isOpen,
  onClose,
  persons,
  relationships,
  index: givenIndex,
  homeId,
  initialPersonId,
  treeId,
  getLifespanLabel,
}: RelationshipCalculatorModalProps) {
  const [person1Id, setPerson1Id] = useState<string | null>(null);
  const [person2Id, setPerson2Id] = useState<string | null>(null);
  const [showSteps, setShowSteps] = useState(false);
  const index = useMemo(() => givenIndex ?? buildFamilyIndex(persons, relationships), [givenIndex, persons, relationships]);
  const prepared = useMemo(() => prepareSearch(persons), [persons]);

  const id1 = person1Id ?? (initialPersonId && initialPersonId !== homeId ? initialPersonId : '');
  const id2 = person2Id ?? homeId ?? '';
  const person1 = index.byId.get(id1);
  const person2 = index.byId.get(id2);

  const detail = useMemo(
    () => (id1 && id2 ? describeRelationship(id1, id2, persons, relationships, index) : null),
    [id1, id2, persons, relationships, index]
  );
  const path = useMemo(() => (id1 && id2 && id1 !== id2 ? findRelationshipPath(index, id1, id2) : null), [index, id1, id2]);
  const related = detail && detail.label !== 'Not related';
  const commonAncestors = (detail?.commonAncestorIds ?? []).map((id) => index.byId.get(id)).filter((p): p is Person => !!p);

  const handleClose = () => {
    setPerson1Id(null);
    setPerson2Id(null);
    setShowSteps(false);
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="How are they related?" size="xl">
      <div className="space-y-6">
        <div className="grid items-end gap-4 sm:grid-cols-[1fr_auto_1fr]">
          <PersonSelector label="Person" selected={person1} onSelect={(id) => setPerson1Id(id)} prepared={prepared} getLifespanLabel={getLifespanLabel} />
          <button
            type="button"
            onClick={() => { setPerson1Id(id2); setPerson2Id(id1); }}
            disabled={!id1 && !id2}
            className="mx-auto mb-1 flex h-9 w-9 items-center justify-center rounded-full border border-gray-200 text-gray-500 hover:bg-gray-50 disabled:opacity-40 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
            aria-label="Swap people"
            title="Swap"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4" />
            </svg>
          </button>
          <PersonSelector
            label={homeId && id2 === homeId ? 'Relative to (home person)' : 'Relative to'}
            selected={person2}
            onSelect={(id) => setPerson2Id(id)}
            prepared={prepared}
            getLifespanLabel={getLifespanLabel}
          />
        </div>

        {person1 && person2 && related && (
          <div className="rounded-2xl bg-gradient-to-br from-emerald-50 to-teal-50 p-6 text-center dark:from-emerald-950/40 dark:to-teal-950/30">
            <p className="text-sm text-gray-600 dark:text-gray-300">{fullName(person1)} is the</p>
            <p className="mt-1 text-3xl font-bold tracking-tight text-emerald-700 dark:text-emerald-400">{detail!.label}</p>
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">of {fullName(person2)}</p>
            {commonAncestors.length > 0 && (
              <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
                Common {commonAncestors.length === 1 ? 'ancestor' : 'ancestors'}: {commonAncestors.map(fullName).join(' and ')}
              </p>
            )}
          </div>
        )}

        {person1 && person2 && path && path.length > 1 && (
          <section aria-labelledby="path-heading">
            <div className="mb-2 flex items-center justify-between">
              <h3 id="path-heading" className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                The connection, step by step <span className="font-normal text-gray-500">({path.length - 1} {path.length === 2 ? 'step' : 'steps'})</span>
              </h3>
              <button type="button" onClick={() => setShowSteps((v) => !v)} className="text-xs text-emerald-600 hover:underline dark:text-emerald-400" aria-expanded={showSteps}>
                {showSteps ? 'Hide explanation' : 'Explain in words'}
              </button>
            </div>
            <PathChain steps={path} index={index} treeId={treeId} getLifespanLabel={getLifespanLabel} />
            {showSteps && (
              <ol className="mt-3 list-decimal space-y-1 rounded-lg bg-gray-50 p-3 pl-8 text-sm text-gray-700 dark:bg-gray-900/40 dark:text-gray-300">
                {explainPath(path, index.byId).map((s, i) => <li key={i}>{s}</li>)}
              </ol>
            )}
          </section>
        )}

        {person1 && person2 && !related && (
          <div className="rounded-xl bg-gray-50 p-6 text-center dark:bg-gray-800">
            <p className="text-gray-500 dark:text-gray-400">
              No connection found between {fullName(person1)} and {fullName(person2)} in this tree yet.
            </p>
          </div>
        )}

        {(!person1 || !person2) && (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Pick two people. OpenTree finds the closest common ancestor and shows every person on the path between them.
          </p>
        )}
      </div>
    </Modal>
  );
}

function PathChain({
  steps, index, treeId, getLifespanLabel,
}: {
  steps: PathStep[];
  index: FamilyIndex;
  treeId?: string;
  getLifespanLabel?: (p: Person) => string;
}) {
  return (
    <ol className="flex flex-wrap items-center gap-y-3" aria-label="Relationship path">
      {steps.map((step, i) => {
        const p = index.byId.get(step.personId);
        const endpoint = i === 0 || i === steps.length - 1;
        const card = (
          <span className={`block rounded-xl border px-3 py-2 text-left ${endpoint ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-900/30' : 'border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800'}`}>
            <span className="block max-w-[11rem] truncate text-sm font-medium text-gray-900 dark:text-gray-100">{fullName(p)}</span>
            {p && getLifespanLabel && <span className="block text-xs text-gray-500 dark:text-gray-400">{getLifespanLabel(p) || '\u00a0'}</span>}
          </span>
        );
        return (
          <li key={`${step.personId}-${i}`} className="flex items-center">
            {i > 0 && (
              <span className="mx-1.5 flex flex-col items-center text-[10px] font-medium uppercase tracking-wide text-gray-400" aria-label={`${edgeWord(step.edge!, p)} of previous`}>
                <span aria-hidden="true" className="text-base leading-none">{step.edge === 'parent' ? '↑' : step.edge === 'child' ? '↓' : '⇄'}</span>
                {edgeWord(step.edge!, p)}
              </span>
            )}
            {treeId && p ? (
              <Link href={`/person/${p.id}?tree=${treeId}`} className="rounded-xl transition hover:ring-2 hover:ring-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                {card}
              </Link>
            ) : card}
          </li>
        );
      })}
    </ol>
  );
}

function PersonSelector({
  label,
  selected,
  onSelect,
  prepared,
  getLifespanLabel,
}: {
  label: string;
  selected?: Person;
  onSelect: (id: string) => void;
  prepared: ReturnType<typeof prepareSearch>;
  getLifespanLabel?: (p: Person) => string;
}) {
  const [query, setQuery] = useState('');
  const inputId = `person-selector-${label.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  const results = useMemo(
    () => (query.trim() ? searchPeople(prepared, { name: query, soundsLike: true }).slice(0, 30) : []),
    [prepared, query]
  );

  return (
    <div className="min-w-0">
      <label htmlFor={inputId} className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">{label}</label>
      {selected ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 dark:border-emerald-700 dark:bg-emerald-900/20">
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-emerald-800 dark:text-emerald-300">{fullName(selected)}</span>
            {getLifespanLabel && <span className="block text-xs text-emerald-700/70 dark:text-emerald-400/70">{getLifespanLabel(selected)}</span>}
          </span>
          <button
            type="button"
            aria-label={`Change ${label}`}
            onClick={() => { onSelect(''); setQuery(''); }}
            className="shrink-0 text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400"
          >
            Change
          </button>
        </div>
      ) : (
        <>
          <input
            id={inputId}
            type="search"
            placeholder="Type a name"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100"
          />
          {results.length > 0 && (
            <ul className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-gray-200 dark:border-gray-600" role="listbox" aria-label={`${label} matches`}>
              {results.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    onClick={() => onSelect(p.id)}
                    className="flex w-full items-baseline justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700"
                  >
                    <span className="truncate text-gray-900 dark:text-gray-100">{fullName(p)}</span>
                    {getLifespanLabel && <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{getLifespanLabel(p)}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
