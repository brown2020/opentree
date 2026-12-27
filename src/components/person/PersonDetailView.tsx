'use client';

import type { UiCtx } from '@/lib/types/uiCtx';

import { PhotoGallery } from '@/components/person/PhotoGallery';
import { DocumentList } from '@/components/person/DocumentList';
import { TimelineView } from '@/components/person/TimelineView';
import { PersonDetailHeader } from '@/components/person/PersonDetailHeader';
import { PersonOverviewTab } from '@/components/person/PersonOverviewTab';
import { PersonDetailModals } from '@/components/person/PersonDetailModals';
import { AiAssistantPanel } from '@/components/person/AiAssistantPanel';
import { lifeStoryToText } from '@/lib/person/lifeStory';

export function PersonDetailView({ ctx }: { ctx: UiCtx }) {
  const { treeId, tree, person, personId, activeTab, showFullDetails, canEdit, lifeStory, sourceGroups } = ctx;
  return (
    <div className="mx-auto max-w-6xl lg:pt-2">
      <PersonDetailHeader ctx={ctx} />
      <PersonOverviewTab ctx={ctx} />
      {showFullDetails && activeTab === 'photos' && tree && (
        <PhotoGallery treeId={treeId} personId={personId} treeOwnerId={tree.userId} canRestore={canEdit} />
      )}

      {showFullDetails && activeTab === 'documents' && tree && (
        <DocumentList treeId={treeId} personId={personId} treeOwnerId={tree.userId} />
      )}

      {showFullDetails && activeTab === 'timeline' && (
        <TimelineView treeId={treeId} personId={personId} />
      )}

      {showFullDetails && canEdit && activeTab === 'assistant' && (
        <AiAssistantPanel
          treeId={treeId}
          person={person}
          draftStory={lifeStory ? lifeStoryToText(lifeStory, sourceGroups) : undefined}
        />
      )}

      <PersonDetailModals ctx={ctx} />
    </div>
  );
}
