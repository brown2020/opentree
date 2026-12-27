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
    relationships, setQuickAddType, setRelModalOpen, setActiveTab, canEdit, lifeStory,
  } = ctx;
  if (activeTab !== 'overview') return null;

  const familyPanel = (
    <PersonFamilyPanel
      personId={personId}
      index={familyIndex}
      relationships={relationships}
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

  const showStory = lifeStory && !genealogyLoading;
  return (
    <div className="space-y-16 pb-20">
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        {showStory ? <LifeStoryCard story={lifeStory} sources={sourceGroups} bio={displayPerson.bio} /> : <div />}
        {familyPanel}
      </div>
      <PersonFactsTimeline events={lifeEvents} treeId={treeId} name={displayPerson.firstName} isLiving={displayPerson.isLiving} loading={genealogyLoading} />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <PersonSources groups={sourceGroups} />
        <div className="space-y-6">
          <PersonNotes bio={showStory ? null : displayPerson.bio} genealogy={genealogy} />
          <PersonMediaLinks genealogy={genealogy} onOpenPhotos={() => setActiveTab('photos')} />
        </div>
      </div>
    </div>
  );
}
