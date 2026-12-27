'use client';

import Link from 'next/link';
import { formatDistanceToNow } from 'date-fns';
import type { Tree } from '@/lib/types';
import { timestampToDate } from '@/lib/firebase/firestore';
import { TreeRings } from './TreeRings';

interface TreeCardProps {
  tree: Tree;
  onDelete?: (tree: Tree) => void;
  isShared?: boolean;
  personCount?: number;
}

export function TreeCard({ tree, onDelete, isShared, personCount }: TreeCardProps) {
  const updatedAt = timestampToDate(tree.updatedAt);
  const labels = [isShared && 'Shared with you', tree.isPublic && 'Public'].filter(Boolean).join(', ');

  return (
    <div className="group relative flex min-h-44 flex-col justify-between overflow-hidden rounded-3xl bg-white p-6 shadow-[0_1px_2px_#312d201a] transition-shadow focus-within:shadow-lg hover:shadow-lg dark:bg-gray-800">
      <TreeRings people={personCount} className="pointer-events-none absolute -right-12 -bottom-14 size-52 text-emerald-800/25 transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none dark:text-emerald-300/20" />
      <div className="relative">
        <h3 className="pr-8 font-serif text-2xl leading-tight tracking-tight text-gray-900 dark:text-gray-100">
          <Link href={`/tree/${tree.id}`} className="outline-none after:absolute after:-inset-6 focus-visible:underline">
            {tree.name}
          </Link>
        </h3>
        {tree.description && <p className="mt-1 line-clamp-2 max-w-[85%] text-sm text-gray-600 dark:text-gray-300">{tree.description}</p>}
      </div>
      <div className="relative mt-6 text-sm text-gray-600 dark:text-gray-300">
        {personCount !== undefined && (
          <p className="font-medium text-gray-900 dark:text-gray-100">
            {`${personCount.toLocaleString()} ${personCount === 1 ? 'person' : 'people'}`}
          </p>
        )}
        <p className="text-xs">
          {labels && `${labels}, `}{labels ? 'updated' : 'Updated'} {updatedAt ? formatDistanceToNow(updatedAt, { addSuffix: true }) : 'recently'}
        </p>
      </div>
      {onDelete && (
        <button
          type="button"
          onClick={() => onDelete(tree)}
          className="absolute top-4 right-4 grid size-9 place-items-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-red-600 focus-visible:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 dark:text-gray-400 dark:hover:bg-gray-700"
          title="Delete tree"
          aria-label={`Delete ${tree.name}`}
        >
          <svg className="size-4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden>
            <path d="M5 7h14M10 11v6m4-6v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" />
          </svg>
        </button>
      )}
    </div>
  );
}
