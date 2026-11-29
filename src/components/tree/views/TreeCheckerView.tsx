'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { Person, Relationship } from '@/lib/types';
import { checkTree, ISSUE_LABELS, type IssueKind } from '@/lib/tree/treeChecker';

interface TreeCheckerViewProps {
  persons: Person[];
  relationships: Relationship[];
  treeId: string;
}

const PAGE = 200;

/** Tree Checker: possible data problems, grouped by kind, with links to each person. */
export function TreeCheckerView({ persons, relationships, treeId }: TreeCheckerViewProps) {
  const issues = useMemo(() => checkTree(persons, relationships), [persons, relationships]);
  const [filter, setFilter] = useState<IssueKind | 'all'>('all');
  const [limit, setLimit] = useState(PAGE);
  const byId = useMemo(() => new Map(persons.map((p) => [p.id, p])), [persons]);
  const counts = useMemo(() => {
    const map = new Map<IssueKind, number>();
    for (const issue of issues) map.set(issue.kind, (map.get(issue.kind) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [issues]);
  const shown = filter === 'all' ? issues : issues.filter((i) => i.kind === filter);

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-gray-200 p-4 dark:border-gray-700">
        <p className="text-sm text-gray-600 dark:text-gray-300">
          {issues.length === 0
            ? `No problems found across ${persons.length.toLocaleString()} people.`
            : `${issues.length.toLocaleString()} possible problems across ${persons.length.toLocaleString()} people. Approximate dates get a few years of leeway; step and adoptive parents are not age-checked.`}
        </p>
        {counts.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => setFilter('all')} className={`rounded-full px-3 py-1 text-xs ${filter === 'all' ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200'}`}>
              All ({issues.length})
            </button>
            {counts.map(([kind, n]) => (
              <button key={kind} type="button" onClick={() => setFilter(kind)} className={`rounded-full px-3 py-1 text-xs ${filter === kind ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200'}`}>
                {ISSUE_LABELS[kind]} ({n})
              </button>
            ))}
          </div>
        )}
      </div>
      <ul className="flex-1 divide-y divide-gray-100 overflow-y-auto dark:divide-gray-700">
        {shown.slice(0, limit).map((issue, i) => (
          <li key={i} className="flex items-start gap-3 px-4 py-3">
            <span
              className={`mt-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                issue.severity === 'error'
                  ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300'
              }`}
            >
              {issue.severity === 'error' ? 'Error' : 'Check'}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-gray-500 dark:text-gray-400">{ISSUE_LABELS[issue.kind]}</div>
              <div className="text-sm text-gray-800 dark:text-gray-200">{issue.message}</div>
              <div className="mt-1 flex flex-wrap gap-3 text-xs">
                {issue.personIds.map((id) => {
                  const p = byId.get(id);
                  return p ? (
                    <Link key={id} href={`/person/${id}?tree=${treeId}`} className="text-emerald-600 hover:underline dark:text-emerald-400">
                      {p.firstName} {p.lastName}
                    </Link>
                  ) : null;
                })}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {shown.length > limit && (
        <div className="border-t border-gray-200 p-3 text-center dark:border-gray-700">
          <button type="button" onClick={() => setLimit((l) => l + PAGE)} className="text-sm text-emerald-600 hover:underline dark:text-emerald-400">
            Show more ({shown.length - limit} remaining)
          </button>
        </div>
      )}
    </div>
  );
}
