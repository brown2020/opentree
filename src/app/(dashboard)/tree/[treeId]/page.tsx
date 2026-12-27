'use client';

import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useParams } from 'next/navigation';
import { useTreeDetails } from '@/lib/hooks/useTree';
import { usePersons } from '@/lib/hooks/usePerson';
import { useRelationships } from '@/lib/hooks/useRelationships';
import { useMembers } from '@/lib/hooks/useMembers';
import { useAuth } from '@/lib/hooks/useAuth';
import { useTreeStore } from '@/lib/stores/treeStore';
import { updateTree } from '@/lib/firebase/firestore';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { commitGedcomImport, type ImportProgress } from '@/lib/tree/commitGedcomImport';
import { suggestHomePerson, type ImportPlan } from '@/lib/gedcom/importPlan';
import { TreePageHeader } from '@/components/tree/TreePageHeader';
import { TreePageMain } from '@/components/tree/TreePageMain';
import { TreePageModals } from '@/components/tree/TreePageModals';
import { FanWorkspace } from '@/components/tree/charts/FanWorkspace';
import { ResearchPanel } from '@/components/research/ResearchPanel';
import { openResearch, startResearch, useResearchStore } from '@/lib/research/session';
import { isActive } from '@/lib/researcher/journal';
import { openResearcher, useResearcherStore } from '@/lib/researcher/session';
import type { FanCamera } from '@/components/tree/charts/FanChart';
import { MAX_FAN_GENERATIONS } from '@/lib/tree/fanChart';
import { useTreePrivacy } from '@/lib/hooks/useTreePrivacy';
import { useDeletePersonDialog } from '@/lib/hooks/useDeletePersonDialog';
import { downloadPedigreeChart } from '@/lib/utils/pedigreeChartExport';
import type { Person, RelationshipType } from '@/lib/types';
import type { PersonSchemaFormData } from '@/lib/utils/validation';
import { buildFamilyIndex, neighborhood } from '@/lib/tree/familyIndex';
import type { PeopleSearchCriteria } from '@/lib/tree/search';

export type ViewMode =
  | 'pedigree'
  | 'fan'
  | 'map'
  | 'discoveries'
  | 'descendants'
  | 'family'
  | 'connected'
  | 'people'
  | 'indexes'
  | 'places'
  | 'checker';

/** Views that fill the window, with the tree's menu and tabs floating over them. */
const WORKSPACE_VIEWS = new Set<ViewMode>(['fan', 'map', 'discoveries']);

/** Above this size the all-in-one connected view is limited to the root's neighborhood. */
const LARGE_TREE = 300;

/** What the address asks for, once, so a reload does not do it again. */
function takeParam(name: string): string | null {
  const url = new URL(window.location.href);
  const value = url.searchParams.get(name);
  if (value === null) return null;
  url.searchParams.delete(name);
  window.history.replaceState(window.history.state, '', url);
  return value || '1';
}

export default function TreePage() {
  const params = useParams()!;
  const treeId = params.treeId as string;
  const { user } = useAuth();

  const { tree, loading: treeLoading, error: treeError, refetch: refetchTree } = useTreeDetails(treeId);
  const { loading: personsLoading, error: personsError, create, remove, refetch: refetchPersons } = usePersons(treeId);
  const {
    relationships,
    loading: relsLoading,
    error: relsError,
    add: addRel,
    refetch: refetchRels,
  } = useRelationships(treeId);
  const {
    members,
    invites,
    add: addMember,
    remove: removeMember,
    revokeInvite,
    updateRole: updateMemberRole,
  } = useMembers(treeId);
  const { persons, selectedPersonId, setSelectedPersonId } = useTreeStore();

  const [chosenView, setViewMode] = useState<ViewMode | null>(null);
  const [fanGenerations, setFanGenerations] = useState(MAX_FAN_GENERATIONS);
  const fanCamera = useRef<FanCamera | null>(null);
  const [searchCriteria, setSearchCriteria] = useState<PeopleSearchCriteria>({});
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [relModalOpen, setRelModalOpen] = useState(false);
  const [relPerson, setRelPerson] = useState<Person | null>(null);
  const [isAddingRel, setIsAddingRel] = useState(false);
  /** `'gedcom'` opens settings on the Import / Export tab. */
  const [settingsOpen, setSettingsOpen] = useState<boolean | 'gedcom'>(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [rootPersonId, setRootPersonId] = useState<string | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // A selection left over from another visit would open a stale person panel.
  useEffect(() => {
    setSelectedPersonId(null);
  }, [treeId, setSelectedPersonId]);

  const panelOpen = useResearchStore((s) => s.panelOpen);
  const setPanelOpen = useResearchStore((s) => s.setPanelOpen);
  useEffect(() => () => setPanelOpen(false), [treeId, setPanelOpen]);

  const isOwner = tree?.userId === user?.uid;
  const canEdit =
    isOwner || members.some((m) => m.userId === user?.uid && m.accessLevel === 'editor');
  const ownerId = tree?.userId;
  const treeLoaded = !personsLoading && !relsLoading;
  const rootFromTree = useRef<string | null>(null);
  useEffect(() => { rootFromTree.current = tree?.rootPersonId ?? null; }, [tree?.rootPersonId]);
  useEffect(() => {
    if (canEdit && treeLoaded && takeParam('import')) setSettingsOpen('gedcom');
  }, [canEdit, treeLoaded]);
  useEffect(() => {
    if (!user || !ownerId || !canEdit || !treeLoaded) return;
    openResearcher({ treeId, ownerId, userId: user.uid });
    void openResearch({ treeId, ownerId, userId: user.uid, displayName: user.displayName })
      .then(() => {
        const phase = useResearchStore.getState().views[treeId]?.phase;
        if (['starting', 'running'].includes(phase)) setPanelOpen(true);
        const home = rootFromTree.current;
        if (phase !== 'idle' || !home || !takeParam('grow')) return;
        setViewMode('fan');
        setPanelOpen(true);
        return startResearch({ treeId, ownerId, userId: user.uid, displayName: user.displayName }, home);
      })
      .catch(() => undefined);
  }, [treeId, ownerId, user, canEdit, treeLoaded, setPanelOpen]);
  useEffect(() => {
    const startWith = canEdit && treeLoaded ? takeParam('research') : null;
    if (!startWith) return;
    useResearcherStore.setState({ startWith });
    setPanelOpen(true);
  }, [canEdit, treeLoaded, setPanelOpen]);
  const aiWorking = useResearcherStore((s) => isActive(s.views[treeId]?.data?.view));
  useEffect(() => { if (aiWorking) setPanelOpen(true); }, [aiWorking, setPanelOpen]);
  const effectiveRoot = rootPersonId || tree?.rootPersonId || null;
  const { getDisplayPersons, getLifespanLabel, canViewFullPerson } = useTreePrivacy(tree, members);
  const displayPersons = useMemo(
    () => getDisplayPersons(persons),
    [persons, getDisplayPersons]
  );
  const familyIndex = useMemo(
    () => buildFamilyIndex(displayPersons, relationships),
    [displayPersons, relationships]
  );
  const chartRoot =
    effectiveRoot && familyIndex.byId.has(effectiveRoot) ? effectiveRoot : displayPersons[0]?.id ?? null;
  const homeId =
    tree?.rootPersonId && familyIndex.byId.has(tree.rootPersonId) ? tree.rootPersonId : chartRoot;
  // An ancestor-only fan would hide the whole family for a founder without parents.
  const viewMode: ViewMode = chosenView ?? (homeId && familyIndex.parents.has(homeId) ? 'fan' : 'connected');
  const connectedPersons = useMemo(() => {
    if (displayPersons.length <= LARGE_TREE || !chartRoot) return displayPersons;
    const keep = neighborhood(familyIndex, chartRoot, LARGE_TREE);
    return displayPersons.filter((p) => keep.has(p.id));
  }, [displayPersons, familyIndex, chartRoot]);

  const handleExportChart = useCallback(() => {
    const root = chartRoot;
    if (!root || !tree || displayPersons.length === 0) return;

    downloadPedigreeChart({
      persons: connectedPersons,
      relationships,
      rootPersonId: root,
      treeName: tree.name,
      getLifespanLabel,
    });
  }, [chartRoot, displayPersons, connectedPersons, tree, relationships, getLifespanLabel]);

  const handleAddPerson = async (data: PersonSchemaFormData) => {
    setIsAdding(true);
    try {
      await create(data);
      setAddModalOpen(false);
    } catch {
      // Error is surfaced by the usePerson hook's error state
    } finally {
      setIsAdding(false);
    }
  };

  const {
    target: deletePerson,
    request: setDeletePerson,
    confirm: handleDeletePerson,
    isDeleting,
    error: deleteError,
  } = useDeletePersonDialog(remove, (person) => {
    if (rootPersonId === person.id) setRootPersonId(null);
    if (tree?.rootPersonId === person.id) refetchTree();
  });

  const handleAddRelationship = async (
    type: RelationshipType,
    person1Id: string,
    person2Id: string
  ) => {
    setIsAddingRel(true);
    try {
      await addRel(type, person1Id, person2Id);
    } catch {
      // Error is surfaced by the useRelationships hook's error state
    } finally {
      setIsAddingRel(false);
    }
  };

  const handleOpenRelModal = (person: Person) => {
    setRelPerson(person);
    setRelModalOpen(true);
  };

  // The chart re-centers locally for everyone; owners and editors also save it as the tree's home person.
  const handleChangeRoot = useCallback(
    async (personId: string) => {
      setRootPersonId(personId);
      setSelectedPersonId(null);
      if (treeId && canEdit) {
        setActionError(null);
        try {
          await updateTree(treeId, { rootPersonId: personId });
          await refetchTree();
        } catch {
          setActionError('The chart moved, but the new home person could not be saved.');
        }
      }
    },
    [treeId, canEdit, setSelectedPersonId, refetchTree]
  );

  const handleSearchSelect = (personId: string) => {
    setSelectedPersonId(personId);
    setRootPersonId(personId);
    if (['people', 'indexes', 'places', 'checker'].includes(viewMode)) setViewMode('pedigree');
  };

  const handleShowInTree = (personId: string) => {
    setSelectedPersonId(null);
    setRootPersonId(personId);
    setViewMode('pedigree');
  };

  const handleIndexSearch = (criteria: PeopleSearchCriteria) => {
    setSearchCriteria(criteria);
    setViewMode('people');
  };

  const handleCommitGedcomImport = async (
    plan: ImportPlan,
    onProgress: (progress: ImportProgress) => void
  ) => {
    setActionError(null);
    try {
      const { personIds } = await commitGedcomImport({
        treeId,
        plan,
        user,
        onProgress,
        refetchPersons,
        refetchRels,
      });
      const home = suggestHomePerson(plan);
      const homeId = home ? personIds.get(home) : undefined;
      if (!effectiveRoot && homeId) await handleChangeRoot(homeId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to import GEDCOM file';
      setActionError(`GEDCOM import error: ${msg}`);
      throw err;
    }
  };

  const handleUpdateTree = async (data: { isPublic?: boolean }) => {
    if (treeId) {
      await updateTree(treeId, data);
      refetchTree();
    }
  };

  if (treeLoading || personsLoading || relsLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  const loadError = persons.length === 0 ? personsError || relsError : null;
  if (tree && loadError) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-center">
        <p className="text-gray-700 dark:text-gray-300">This tree could not be loaded.</p>
        <p className="max-w-md text-sm text-gray-500 dark:text-gray-400">{loadError}</p>
        <button
          type="button"
          onClick={() => { void refetchPersons(); void refetchRels(); }}
          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
        >
          Try again
        </button>
      </div>
    );
  }

  if (!tree) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center">
        <p className="text-gray-500 dark:text-gray-400">
          {treeError ? 'Unable to load this tree. You may not have access.' : 'Tree not found'}
        </p>
      </div>
    );
  }

  const treePageCtx = {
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
    deleteError,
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
    viewMode,
  };

  return (
    <div className={`flex h-full flex-col ${panelOpen ? 'lg:mr-[396px]' : ''}`}>
      {actionError && (
        <div role="alert" className={`flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-400 ${
          WORKSPACE_VIEWS.has(viewMode) ? 'fixed inset-x-4 top-28 z-50 mx-auto max-w-lg' : 'mb-4'
        }`}>
          <span>{actionError}</span>
          <button type="button" aria-label="Dismiss error" onClick={() => setActionError(null)} className="ml-4 text-xl">×</button>
        </div>
      )}
      {WORKSPACE_VIEWS.has(viewMode) && chartRoot ? (
        <FanWorkspace
          view={viewMode as 'fan' | 'map' | 'discoveries'}
          relationships={relationships}
          tree={tree}
          index={familyIndex}
          rootId={chartRoot}
          generations={fanGenerations}
          onGenerations={setFanGenerations}
          camera={fanCamera}
          canEdit={canEdit}
          canViewFull={canViewFullPerson}
          getLifespanLabel={getLifespanLabel}
          onView={(view) => { setSelectedPersonId(null); setViewMode(view); }}
          onCenter={(id) => { if (viewMode === 'fan') setViewMode('fan'); setRootPersonId(id); }}
          onSetHome={(id) => { setViewMode('fan'); void handleChangeRoot(id); }}
          onSettings={() => setSettingsOpen(true)}
          onCalculate={() => setCalcOpen(true)}
          onAdd={() => setAddModalOpen(true)}
          onDelete={setDeletePerson}
          onLink={handleOpenRelModal}
        />
      ) : (
        <>
          <TreePageHeader ctx={treePageCtx} />
          <TreePageMain ctx={treePageCtx} />
        </>
      )}
      {canEdit && user && (
        <ResearchPanel
          tree={tree}
          user={user}
          index={familyIndex}
          persons={displayPersons}
          homeId={homeId}
          getLifespanLabel={getLifespanLabel}
          onShowPerson={(id) => { setSelectedPersonId(null); setRootPersonId(id); }}
          onAddPerson={() => setAddModalOpen(true)}
        />
      )}
      <TreePageModals ctx={treePageCtx} />
    </div>
  );
}
