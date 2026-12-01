'use client';

import { useState, useCallback, useMemo, useEffect } from 'react';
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
import { useTreePrivacy } from '@/lib/hooks/useTreePrivacy';
import { downloadPedigreeChart } from '@/lib/utils/pedigreeChartExport';
import type { Person, RelationshipType } from '@/lib/types';
import type { PersonSchemaFormData } from '@/lib/utils/validation';
import { buildFamilyIndex, neighborhood } from '@/lib/tree/familyIndex';
import type { PeopleSearchCriteria } from '@/lib/tree/search';

export type ViewMode =
  | 'pedigree'
  | 'fan'
  | 'descendants'
  | 'family'
  | 'connected'
  | 'people'
  | 'indexes'
  | 'places'
  | 'checker';

/** Above this size the all-in-one connected view is limited to the root's neighborhood. */
const LARGE_TREE = 300;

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
  const [searchCriteria, setSearchCriteria] = useState<PeopleSearchCriteria>({});
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [deletePerson, setDeletePerson] = useState<Person | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [relModalOpen, setRelModalOpen] = useState(false);
  const [relPerson, setRelPerson] = useState<Person | null>(null);
  const [isAddingRel, setIsAddingRel] = useState(false);
  /** `'gedcom'` opens settings on the Import / Export tab. */
  const [settingsOpen, setSettingsOpen] = useState<boolean | 'gedcom'>(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [rootPersonId, setRootPersonId] = useState<string | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  // A selection left over from another visit would open a stale person panel.
  useEffect(() => {
    setSelectedPersonId(null);
  }, [treeId, setSelectedPersonId]);

  const isOwner = tree?.userId === user?.uid;
  const canEdit =
    isOwner || members.some((m) => m.userId === user?.uid && m.accessLevel === 'editor');
  const effectiveRoot = rootPersonId || tree?.rootPersonId || null;
  const { getDisplayPersons, getLifespanLabel, canViewFullPerson } = useTreePrivacy(tree, members);
  const displayPersons = useMemo(
    () => getDisplayPersons(persons),
    [persons, getDisplayPersons]
  );
  const viewMode: ViewMode = chosenView ?? (persons.length > LARGE_TREE ? 'pedigree' : 'connected');
  const familyIndex = useMemo(
    () => buildFamilyIndex(displayPersons, relationships),
    [displayPersons, relationships]
  );
  const chartRoot =
    effectiveRoot && familyIndex.byId.has(effectiveRoot) ? effectiveRoot : displayPersons[0]?.id ?? null;
  const homeId =
    tree?.rootPersonId && familyIndex.byId.has(tree.rootPersonId) ? tree.rootPersonId : chartRoot;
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

  const handleDeletePerson = async () => {
    if (!deletePerson) return;
    setIsDeleting(true);
    try {
      await remove(deletePerson.id);
      setDeletePerson(null);
    } catch {
      // Error is surfaced by the usePerson hook's error state
    } finally {
      setIsDeleting(false);
    }
  };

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
        try {
          await updateTree(treeId, { rootPersonId: personId });
        } catch {
          // Saving the home person is best effort; the local view already moved.
        }
      }
    },
    [treeId, canEdit, setSelectedPersonId]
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
    setImportError(null);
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
      setImportError(msg);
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
    importError,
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
    setImportError,
    setIsAdding,
    setIsAddingRel,
    setIsDeleting,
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
    <div className="flex h-full flex-col">
      <TreePageHeader ctx={treePageCtx} />
      <TreePageMain ctx={treePageCtx} />
      <TreePageModals ctx={treePageCtx} />
    </div>
  );
}
