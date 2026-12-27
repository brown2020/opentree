'use client';

import type { UiCtx } from '@/lib/types/uiCtx';

import { FamilyTree } from '@/components/tree/FamilyTree';
import { Button } from '@/components/ui/Button';
import { TreeChartsView } from '@/components/tree/charts/TreeChartsView';
import { PeopleSearchView } from '@/components/tree/views/PeopleSearchView';
import { IndexesView } from '@/components/tree/views/IndexesView';
import { ResearchHubView } from '@/components/tree/views/ResearchHubView';
import { PlacesTimeView } from '@/components/tree/views/PlacesTimeView';
import { ActivityFeed } from '@/components/tree/ActivityFeed';

export function TreePageMain({ ctx }: { ctx: UiCtx }) {
  const {
    activityOpen,
    addMember,
    addModalOpen,
    addRel,
    calcOpen,
    canEdit,
    canViewFullPerson,
    chartRoot,
    connectedPersons,
    familyIndex,
    handleIndexSearch,
    handleShowInTree,
    homeId,
    searchCriteria,
    setSearchCriteria,
    create,
    deletePerson,
    displayPersons,
    effectiveRoot,
    getDisplayPersons,
    getLifespanLabel,
    handleAddPerson,
    handleAddRelationship,
    handleChangeRoot,
    handleCommitGedcomImport,
    handleDeletePerson,
    handleExportChart,
    handleOpenRelModal,
    handleSearchSelect,
    handleUpdateTree,
    invites,
    isAdding,
    isAddingRel,
    isDeleting,
    isOwner,
    members,
    params,
    persons,
    personsLoading,
    refetchPersons,
    refetchRels,
    refetchTree,
    relModalOpen,
    relPerson,
    relationships,
    relsLoading,
    remove,
    removeMember,
    revokeInvite,
    rootPersonId,
    selectedPersonId,
    setActivityOpen,
    setAddModalOpen,
    setCalcOpen,
    setDeletePerson,
    setIsAdding,
    setIsAddingRel,
    setRelModalOpen,
    setRelPerson,
    setRootPersonId,
    setSelectedPersonId,
    setSettingsOpen,
    setViewMode,
    settingsOpen,
    tree,
    treeError,
    treeId,
    treeLoading,
    updateMemberRole,
    user,
    viewMode
  } = ctx;
  const requestDelete = (personId: string) => {
    const person = persons.find((p: UiCtx) => p.id === personId);
    if (person) setDeletePerson(person);
  };
  return (
    <>
      {/* Main content + activity sidebar */}
      <div className="flex flex-1 gap-4 overflow-hidden">
      <div className="flex-1 overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
        {persons.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center p-12">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900/30">
              <svg
                className="h-8 w-8 text-emerald-600 dark:text-emerald-400"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                />
              </svg>
            </div>
            <h3 className="mb-2 text-lg font-semibold text-gray-900 dark:text-gray-100">
              No people in this tree
            </h3>
            <p className="mb-6 text-center text-sm text-gray-500 dark:text-gray-400">
              Start by adding the first person to your family tree, or import
              a GEDCOM file.
            </p>
            <div className="flex gap-3">
              <Button onClick={() => setAddModalOpen(true)}>
                Add First Person
              </Button>
              <Button
                variant="outline"
                onClick={() => setSettingsOpen('gedcom')}
              >
                Import GEDCOM
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex h-full flex-col">
            <ViewTabs viewMode={viewMode} setViewMode={setViewMode} personCount={persons.length} />
            <div className="min-h-0 flex-1">
              {(viewMode === 'pedigree' || viewMode === 'descendants' || viewMode === 'family') && chartRoot ? (
                <TreeChartsView
                  kind={viewMode}
                  index={familyIndex}
                  rootId={chartRoot}
                  treeId={treeId}
                  selectedPersonId={selectedPersonId}
                  onSelectPerson={setSelectedPersonId}
                  onChangeRoot={handleChangeRoot}
                  getLifespanLabel={getLifespanLabel}
                  canViewFull={canViewFullPerson}
                  onDeletePerson={canEdit ? requestDelete : undefined}
                />
              ) : viewMode === 'connected' ? (
                <div className="flex h-full flex-col">
                  {connectedPersons.length < displayPersons.length && (
                    <p className="border-b border-gray-200 px-4 py-2 text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">
                      Showing the {connectedPersons.length} people closest to the home person out of {displayPersons.length.toLocaleString()}. Re-center on anyone to explore further.
                    </p>
                  )}
                  <div className="min-h-0 flex-1">
                    <FamilyTree
                      persons={connectedPersons}
                      relationships={relationships}
                      selectedPersonId={selectedPersonId}
                      onSelectPerson={setSelectedPersonId}
                      treeId={treeId}
                      rootPersonId={chartRoot}
                      onChangeRoot={handleChangeRoot}
                      getLifespanLabel={getLifespanLabel}
                    />
                  </div>
                </div>
              ) : viewMode === 'people' ? (
                <PeopleSearchView
                  persons={displayPersons}
                  treeId={treeId}
                  criteria={searchCriteria}
                  onCriteriaChange={setSearchCriteria}
                  getLifespanLabel={getLifespanLabel}
                  onShowInTree={handleShowInTree}
                  onAddRelationship={canEdit ? (person: UiCtx) =>
                    handleOpenRelModal(persons.find((p: UiCtx) => p.id === person.id) ?? person)
                    : undefined}
                  onDeletePerson={canEdit ? requestDelete : undefined}
                />
              ) : viewMode === 'indexes' ? (
                <IndexesView
                  persons={displayPersons}
                  onSurname={(surname) => handleIndexSearch({ surname })}
                  onPlace={(place) => handleIndexSearch({ place })}
                />
              ) : viewMode === 'places' ? (
                <PlacesTimeView
                  persons={displayPersons}
                  index={familyIndex}
                  homeId={homeId}
                  treeId={treeId}
                  onShowInTree={handleShowInTree}
                />
              ) : viewMode === 'checker' ? (
                <ResearchHubView
                  persons={displayPersons}
                  relationships={relationships}
                  index={familyIndex}
                  treeId={treeId}
                  homeId={homeId}
                  getLifespanLabel={getLifespanLabel}
                  onShowInTree={handleShowInTree}
                />
              ) : null}
            </div>
          </div>
        )}
      </div>

      {/* Activity panel */}
      {activityOpen && (
        <div className="hidden w-72 shrink-0 overflow-y-auto rounded-xl border border-gray-200 bg-white p-4 lg:block dark:border-gray-700 dark:bg-gray-800">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              Recent Activity
            </h3>
            <button
              type="button"
              aria-label="Close activity feed"
              onClick={() => setActivityOpen(false)}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          <ActivityFeed treeId={treeId} />
        </div>
      )}
      </div>

    </>
  );
}

const VIEW_TABS: { value: string; label: string; group: 'chart' | 'data' }[] = [
  { value: 'pedigree', label: 'Pedigree', group: 'chart' },
  { value: 'fan', label: 'Fan', group: 'chart' },
  { value: 'descendants', label: 'Descendants', group: 'chart' },
  { value: 'family', label: 'Family', group: 'chart' },
  { value: 'connected', label: 'Connected', group: 'chart' },
  { value: 'map', label: 'Map', group: 'chart' },
  { value: 'discoveries', label: 'Discoveries', group: 'chart' },
  { value: 'people', label: 'People', group: 'data' },
  { value: 'indexes', label: 'Surnames & places', group: 'data' },
  { value: 'places', label: 'Places & time', group: 'data' },
  { value: 'checker', label: 'Research hub', group: 'data' },
];

function ViewTabs({
  viewMode,
  setViewMode,
  personCount,
}: {
  viewMode: string;
  setViewMode: (mode: string) => void;
  personCount: number;
}) {
  return (
    <div className="flex items-center gap-1 overflow-x-auto border-b border-gray-200 px-2 dark:border-gray-700" role="tablist" aria-label="Tree views">
      {VIEW_TABS.map((tab, i) => (
        <span key={tab.value} className="flex items-center">
          {i > 0 && VIEW_TABS[i - 1].group !== tab.group && (
            <span className="mx-2 h-5 w-px bg-gray-200 dark:bg-gray-700" aria-hidden="true" />
          )}
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === tab.value}
            onClick={() => setViewMode(tab.value)}
            className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
              viewMode === tab.value
                ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
            }`}
          >
            {tab.label}
          </button>
        </span>
      ))}
      <span className="ml-auto whitespace-nowrap px-3 text-xs text-gray-400">{personCount.toLocaleString()} {personCount === 1 ? 'person' : 'people'}</span>
    </div>
  );
}
