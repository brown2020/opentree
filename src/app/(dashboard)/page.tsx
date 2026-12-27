'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTrees } from '@/lib/hooks/useTree';
import { useAuth } from '@/lib/hooks/useAuth';
import { ACTIVITY_ICONS } from '@/lib/utils/activityIcons';
import { useDashboardData } from '@/lib/hooks/useDashboardData';
import { Button } from '@/components/ui/Button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { ConfirmModal } from '@/components/ui/Modal';
import { TreeCard } from '@/components/tree/TreeCard';
import { CreateTreeModal } from '@/components/tree/CreateTreeModal';
import { StartFamily } from '@/components/start/StartFamily';
import { SproutIcon } from '@/components/research/GrowButton';
import type { Tree } from '@/lib/types';
import type { TreeSchemaFormData } from '@/lib/utils/validation';
import { timestampToDate } from '@/lib/firebase/firestore';
import { formatDistanceToNow } from 'date-fns';

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}


export default function DashboardPage() {
  const router = useRouter();
  const { user } = useAuth();
  const { trees, loading, error, create, remove } = useTrees();
  const {
    sharedTrees,
    sharedLoading,
    treeStats,
    consolidatedActivity,
    activityLoading,
    dashboardTreeCount,
  } = useDashboardData(user?.uid, trees);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [deleteTree, setDeleteTree] = useState<Tree | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleCreateTree = async (data: TreeSchemaFormData) => {
    setIsCreating(true);
    const treeId = await create(data);
    setIsCreating(false);

    if (treeId) {
      setCreateModalOpen(false);
      router.push(`/tree/${treeId}`);
    }
  };

  const handleDeleteTree = async () => {
    if (!deleteTree) return;

    setIsDeleting(true);
    await remove(deleteTree.id);
    setIsDeleting(false);
    setDeleteTree(null);
  };

  // Sort trees by updatedAt descending
  const sortedTrees = [...trees].sort((a, b) => {
    const aTime = timestampToDate(a.updatedAt)?.getTime() || 0;
    const bTime = timestampToDate(b.updatedAt)?.getTime() || 0;
    return bTime - aTime;
  });

  if (loading || sharedLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center">
        <p className="mb-4 text-red-500">{error}</p>
        <Button onClick={() => window.location.reload()}>Try Again</Button>
      </div>
    );
  }

  const firstName = user?.displayName?.split(' ')[0];
  const isStarting = dashboardTreeCount === 0 || startOpen;

  return (
    <div className="mx-auto max-w-6xl lg:pt-4">
      {startOpen && dashboardTreeCount > 0 && (
        <button type="button" onClick={() => setStartOpen(false)} className="mb-6 text-sm font-medium text-emerald-800 hover:underline dark:text-emerald-300">
          Back to your trees
        </button>
      )}
      {isStarting ? (
        <StartFamily onEmptyTree={() => setCreateModalOpen(true)} />
      ) : (
        <div className="space-y-12 pb-16">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-5">
            <h1 className="font-serif text-4xl tracking-tight text-gray-900 sm:text-5xl dark:text-gray-100">
              {getGreeting()}{firstName ? `, ${firstName}` : ''}
            </h1>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => setCreateModalOpen(true)} className="rounded-full border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-800 hover:bg-white dark:border-gray-600 dark:text-gray-100 dark:hover:bg-gray-800">
                New Tree
              </button>
              <button type="button" onClick={() => setStartOpen(true)} className="inline-flex items-center gap-2 rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800">
                <SproutIcon /> Research a family
              </button>
            </div>
          </div>
          {([['Your trees', sortedTrees, false], ['Shared with you', sharedTrees, true]] as const).map(([title, list, isShared]) => list.length > 0 && (
            <section key={title}>
              <h2 className="mb-4 text-2xl tracking-tight text-gray-900 dark:text-gray-100">{title}</h2>
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((tree) => (
                  <TreeCard
                    key={tree.id}
                    tree={tree}
                    isShared={isShared}
                    onDelete={isShared ? undefined : setDeleteTree}
                    personCount={treeStats.get(tree.id)?.personCount}
                  />
                ))}
              </div>
            </section>
          ))}

          {/* Consolidated recent activity */}
          {consolidatedActivity.length > 0 && (
            <div>
              <h2 className="mb-2 text-2xl tracking-tight text-gray-900 dark:text-gray-100">Lately</h2>
              <div>
                {activityLoading ? (
                  <div className="flex items-center justify-center p-8">
                    <LoadingSpinner />
                  </div>
                ) : (
                  <ul className="divide-y divide-gray-200 dark:divide-gray-700">
                    {consolidatedActivity.map((a) => {
                      const ts = timestampToDate(a.timestamp);
                      const config = ACTIVITY_ICONS[a.type] ?? ACTIVITY_ICONS.tree_updated;
                      return (
                        <li key={`${a.treeId}-${a.id}`} className="flex items-start gap-3 py-3">
                          <div
                            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${config.color}`}
                          >
                            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={config.icon} />
                            </svg>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm text-gray-900 dark:text-gray-100">
                              {a.description}
                            </p>
                            <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                              {a.userDisplayName && (
                                <>
                                  <span className="font-medium">{a.userDisplayName}</span>
                                  {' · '}
                                </>
                              )}
                              <span className="font-medium">{a.treeName}</span>
                              {ts && (
                                <> · {formatDistanceToNow(ts, { addSuffix: true })}</>
                              )}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <CreateTreeModal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        onSubmit={handleCreateTree}
        loading={isCreating}
      />

      <ConfirmModal
        isOpen={!!deleteTree}
        onClose={() => setDeleteTree(null)}
        onConfirm={handleDeleteTree}
        title="Delete Family Tree"
        message={`Are you sure you want to delete "${deleteTree?.name}"? This will permanently delete all people, photos, and documents in this tree. This action cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        loading={isDeleting}
      />
    </div>
  );
}
