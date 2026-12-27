'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { useParams } from 'next/navigation';
import { IntakeView } from '@/components/intake/IntakeView';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { useTreeWorkspace } from '@/lib/hooks/useTreeWorkspace';

export default function AddMaterialPage() {
  const treeId = useParams()!.treeId as string;
  const { user, tree, persons, index, canEdit, getLifespanLabel, loading, error } = useTreeWorkspace(treeId);
  const ctx = useMemo(() => (tree && user ? { treeId, ownerId: tree.userId, userId: user.uid } : null), [treeId, tree, user]);
  if (loading) return <div className="flex min-h-[50vh] items-center justify-center"><LoadingSpinner size="lg" /></div>;
  if (!tree || !ctx || error || !canEdit) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-center text-gray-700 dark:text-gray-300">
        <p>{tree && !error ? 'Only the owner and editors of this tree can add to it.' : 'This tree could not be loaded.'}</p>
        <Link href={tree ? `/tree/${treeId}` : '/'} className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">Back</Link>
      </div>
    );
  }
  return <IntakeView ctx={ctx} tree={tree} index={index} persons={persons} getLifespanLabel={getLifespanLabel} />;
}
