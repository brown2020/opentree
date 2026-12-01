'use client';

import type { UiCtx } from '@/lib/types/uiCtx';

import { PersonFactsTimeline } from '@/components/person/PersonFactsTimeline';
import { PersonFamilyPanel } from '@/components/person/PersonFamilyPanel';
import { PersonMediaLinks, PersonNotes, PersonSources } from '@/components/person/PersonSourcesMedia';
import { LifeStoryCard } from '@/components/person/LifeStoryCard';

export function PersonOverviewTab({ ctx }: { ctx: UiCtx }) {
  const {
    activeTab, showFullDetails, displayPerson, personId, treeId, familyIndex, genealogy,
    genealogyLoading, lifeEvents, sourceGroups, getLifespanLabel, canViewFullPerson,
    setQuickAddType, setRelModalOpen, setActiveTab, canEdit, lifeStory,
  } = ctx;
  if (activeTab !== 'overview') return null;

  const familyPanel = (
    <PersonFamilyPanel
      personId={personId}
      index={familyIndex}
      treeId={treeId}
      getLifespanLabel={getLifespanLabel}
      canViewFull={canViewFullPerson}
      onQuickAdd={canEdit ? setQuickAddType : undefined}
      onAddRelationship={canEdit ? () => setRelModalOpen(true) : undefined}
    />
  );

  if (!showFullDetails && displayPerson.isLiving) {
    return (
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
          This person may be living, so their details are private. Only the tree owner and editors can see them.
        </div>
        <div className="lg:col-start-3">{familyPanel}</div>
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        {lifeStory && !genealogyLoading && <LifeStoryCard story={lifeStory} sources={sourceGroups} />}
        <PersonFactsTimeline events={lifeEvents} treeId={treeId} loading={genealogyLoading} />
        <PersonNotes bio={displayPerson.bio} genealogy={genealogy} />
        <PersonSources groups={sourceGroups} />
        <PersonMediaLinks genealogy={genealogy} onOpenPhotos={() => setActiveTab('photos')} />
      </div>
      <div className="space-y-6">{familyPanel}</div>
    </div>
  );
}
