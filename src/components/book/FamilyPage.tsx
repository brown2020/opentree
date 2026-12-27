'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { useTreeWorkspace } from '@/lib/hooks/useTreeWorkspace';
import type { Person, Relationship, Tree } from '@/lib/types';
import type { FamilyIndex } from '@/lib/tree/familyIndex';

export interface FamilyWorkspace {
  treeId: string;
  userId: string;
  tree: Tree;
  persons: Person[];
  relationships: Relationship[];
  index: FamilyIndex;
  canEdit: boolean;
  isOwner: boolean;
  getLifespanLabel: (person: Person) => string;
}

export const quiet = 'min-h-11 text-[15px] font-medium text-emerald-700 hover:underline dark:text-emerald-400';

/** Loads the tree for one of the family pages and gives them all the same way back. */
export function FamilyPage({ back, children }: { back: 'tree' | 'family'; children: (w: FamilyWorkspace) => ReactNode }) {
  const treeId = useParams()!.treeId as string;
  const { user, tree, persons, relationships, index, canEdit, getLifespanLabel, loading, error } = useTreeWorkspace(treeId);
  if (loading) return <div className="flex min-h-[50vh] items-center justify-center"><LoadingSpinner size="lg" /></div>;
  if (!tree || !user || error) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-center text-gray-700 dark:text-gray-300">
        <p>This tree could not be loaded.</p>
        <Link href="/" className={quiet}>Back</Link>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-3xl pb-24 print:max-w-none print:pb-0">
      <Link href={back === 'tree' ? `/tree/${treeId}` : `/tree/${treeId}/family`} className={`${quiet} inline-flex items-center print:hidden`}>← {back === 'tree' ? tree.name : 'For the family'}</Link>
      {children({ treeId, userId: user.uid, tree, persons, relationships, index, canEdit, isOwner: tree.userId === user.uid, getLifespanLabel })}
    </div>
  );
}
