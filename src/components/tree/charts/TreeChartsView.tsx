'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { Person } from '@/lib/types';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  DESC_CARD_HEIGHT,
  layoutDescendants,
  layoutPedigree,
} from '@/lib/tree/chartLayouts';
import { ChartCanvas } from './ChartCanvas';
import { PersonChartCard } from './PersonChartCard';
import { FamilyGroupView } from './FamilyGroupView';

export type ChartKind = 'pedigree' | 'descendants' | 'family';

interface TreeChartsViewProps {
  kind: ChartKind;
  index: FamilyIndex;
  rootId: string;
  treeId: string;
  selectedPersonId: string | null;
  onSelectPerson: (id: string | null) => void;
  onChangeRoot: (id: string) => void;
  getLifespanLabel: (person: Person) => string;
  canViewFull: (person: Person) => boolean;
  /** Owners and editors only; opens the Delete Person confirm dialog. */
  onDeletePerson?: (id: string) => void;
}

const GENERATION_OPTIONS = [3, 4, 5, 6, 7, 8, 10];

/** Pedigree, descendant, and family-group views for any tree size. */
export function TreeChartsView({
  kind,
  index,
  rootId,
  treeId,
  selectedPersonId,
  onSelectPerson,
  onChangeRoot,
  getLifespanLabel,
  canViewFull,
  onDeletePerson,
}: TreeChartsViewProps) {
  const [pedigreeGenerations, setPedigreeGenerations] = useState(5);
  const [descendantGenerations, setDescendantGenerations] = useState(4);
  const generations = kind === 'pedigree' ? pedigreeGenerations : descendantGenerations;
  const setGenerations = kind === 'pedigree' ? setPedigreeGenerations : setDescendantGenerations;

  const pedigree = useMemo(
    () => (kind === 'pedigree' ? layoutPedigree(index, rootId, pedigreeGenerations) : null),
    [kind, index, rootId, pedigreeGenerations]
  );
  const descendants = useMemo(
    () => (kind === 'descendants' ? layoutDescendants(index, rootId, descendantGenerations) : null),
    [kind, index, rootId, descendantGenerations]
  );

  const root = index.byId.get(rootId);
  const selected = selectedPersonId ? index.byId.get(selectedPersonId) : undefined;

  const spouseLine = (ids: string[] | undefined) => {
    if (!ids || ids.length === 0) return undefined;
    const names = ids
      .map((id) => index.byId.get(id))
      .filter((p): p is Person => !!p)
      .map((p) => `${p.firstName} ${p.lastName}`);
    return `m. ${names[0]}${names.length > 1 ? ` +${names.length - 1}` : ''}`;
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-gray-200 px-4 py-2 text-sm dark:border-gray-700">
        <span className="text-gray-500 dark:text-gray-400">
          {kind === 'pedigree' ? 'Ancestors of' : kind === 'descendants' ? 'Descendants of' : 'Family of'}{' '}
          <span className="font-medium text-gray-900 dark:text-gray-100">
            {root ? `${root.firstName} ${root.lastName}` : '—'}
          </span>
        </span>
        {kind !== 'family' && (
          <label className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
            Generations
            <select
              value={generations}
              onChange={(e) => setGenerations(Number(e.target.value))}
              className="rounded-md border border-gray-200 bg-white px-2 py-1 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100"
            >
              {GENERATION_OPTIONS.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </label>
        )}
        {kind === 'descendants' && descendants?.truncated && (
          <span className="text-xs text-amber-600 dark:text-amber-400">
            Showing the first {descendants.nodes.length.toLocaleString()} descendants; reduce generations or re-center to see more.
          </span>
        )}
        <span className="ml-auto hidden text-xs text-gray-400 md:inline">
          Drag to pan, scroll to zoom. Click a person for options; arrows open more generations.
        </span>
      </div>

      <div className="relative flex-1 overflow-hidden">
        {kind === 'family' ? (
          <FamilyGroupView
            index={index}
            focusId={rootId}
            treeId={treeId}
            getLifespanLabel={getLifespanLabel}
            canViewFull={canViewFull}
            onFocus={onChangeRoot}
          />
        ) : (
          <ChartCanvas
            layout={(kind === 'pedigree' ? pedigree : descendants)!}
            cardWidth={CARD_WIDTH}
            cardHeight={kind === 'pedigree' ? CARD_HEIGHT : DESC_CARD_HEIGHT}
            focusId={rootId}
            anchor={kind === 'pedigree' ? 'left' : 'top'}
            ariaLabel={kind === 'pedigree' ? 'Pedigree chart' : 'Descendant chart'}
            renderNode={(node) => {
              const person = index.byId.get(node.id);
              if (!person) return null;
              return (
                <PersonChartCard
                  person={person}
                  width={CARD_WIDTH}
                  height={kind === 'pedigree' ? CARD_HEIGHT : DESC_CARD_HEIGHT}
                  lifespan={getLifespanLabel(person)}
                  selected={node.id === selectedPersonId}
                  isFocus={node.id === rootId}
                  subtitle={kind === 'descendants' ? spouseLine(node.spouseIds) : undefined}
                  more={node.hasMore ? (kind === 'pedigree' ? 'right' : 'down') : undefined}
                  onSelect={(id) => onSelectPerson(id === selectedPersonId ? null : id)}
                  onExpand={onChangeRoot}
                />
              );
            }}
          />
        )}

        {selected && kind !== 'family' && (
          <div className="absolute left-4 top-4 w-64 rounded-xl border border-gray-200 bg-white p-4 shadow-lg dark:border-gray-700 dark:bg-gray-800">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-semibold text-gray-900 dark:text-gray-100">
                  {selected.firstName} {selected.lastName}
                </div>
                <div className="text-sm text-gray-500 dark:text-gray-400">{getLifespanLabel(selected)}</div>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => onSelectPerson(null)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
              >
                ×
              </button>
            </div>
            <div className="mt-3 flex flex-col gap-2 text-sm">
              <Link
                href={`/person/${selected.id}?tree=${treeId}`}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-center font-medium text-white hover:bg-emerald-700"
              >
                View profile
              </Link>
              {selected.id !== rootId && (
                <button
                  type="button"
                  onClick={() => onChangeRoot(selected.id)}
                  className="rounded-lg border border-gray-200 px-3 py-1.5 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  Center chart on {selected.firstName}
                </button>
              )}
              {onDeletePerson && (
                <button
                  type="button"
                  onClick={() => onDeletePerson(selected.id)}
                  className="rounded-lg border border-red-200 px-3 py-1.5 text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-900/20"
                >
                  Delete person
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
