'use client';

import { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { useTreeDetails } from '@/lib/hooks/useTree';
import { usePersons } from '@/lib/hooks/usePerson';
import { useRelationships } from '@/lib/hooks/useRelationships';
import { useTreeStore } from '@/lib/stores/treeStore';
import { useTreePrivacy } from '@/lib/hooks/useTreePrivacy';
import { PublicTreeContent } from '@/components/tree/PublicTreeContent';
import { buildFamilyIndex, neighborhood } from '@/lib/tree/familyIndex';
import {
  PublicTreeLoading,
  PublicTreeNotFound,
  PublicTreePrivate,
} from '@/components/tree/PublicTreeStatus';

type ViewMode = 'tree' | 'list';

const PUBLIC_VIEW_LIMIT = 300;

export default function PublicTreePage() {
  const params = useParams();
  const treeId = params.treeId as string;

  const { tree, loading: treeLoading, error: treeError } = useTreeDetails(treeId);
  const { loading: personsLoading, error: personsError } = usePersons(treeId);
  const { relationships, loading: relsLoading } = useRelationships(treeId);
  const { persons, selectedPersonId, setSelectedPersonId } = useTreeStore();

  const [viewMode, setViewMode] = useState<ViewMode>('tree');
  const [rootPersonId, setRootPersonId] = useState<string | null>(null);

  const { getDisplayPersons, getLifespanLabel } = useTreePrivacy(tree, []);
  const displayPersons = useMemo(
    () => getDisplayPersons(persons),
    [persons, getDisplayPersons]
  );

  const effectiveRoot = rootPersonId || tree?.rootPersonId || null;
  // Large trees show the people nearest the home person, like the owner's connected view.
  const visiblePersons = useMemo(() => {
    if (displayPersons.length <= PUBLIC_VIEW_LIMIT) return displayPersons;
    const index = buildFamilyIndex(displayPersons, relationships);
    const root = effectiveRoot && index.byId.has(effectiveRoot) ? effectiveRoot : displayPersons[0].id;
    const keep = neighborhood(index, root, PUBLIC_VIEW_LIMIT);
    return displayPersons.filter((p) => keep.has(p.id));
  }, [displayPersons, relationships, effectiveRoot]);
  const selectedPerson = selectedPersonId
    ? displayPersons.find((p) => p.id === selectedPersonId) ?? null
    : null;

  const handleSearchSelect = (personId: string) => {
    setSelectedPersonId(personId);
    setRootPersonId(personId);
  };

  if (treeLoading || personsLoading || relsLoading) return <PublicTreeLoading />;
  if (!tree || treeError || personsError) return <PublicTreeNotFound />;
  if (!tree.isPublic) return <PublicTreePrivate />;

  return (
    <PublicTreeContent
      tree={tree}
      treeId={treeId}
      displayPersons={visiblePersons}
      totalPersons={displayPersons.length}
      searchPersons={displayPersons}
      relationships={relationships}
      selectedPersonId={selectedPersonId}
      selectedPerson={selectedPerson}
      viewMode={viewMode}
      effectiveRoot={effectiveRoot}
      setViewMode={setViewMode}
      setSelectedPersonId={setSelectedPersonId}
      setRootPersonId={setRootPersonId}
      handleSearchSelect={handleSearchSelect}
      getLifespanLabel={getLifespanLabel}
    />
  );
}
