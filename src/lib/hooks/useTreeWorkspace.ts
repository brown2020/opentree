'use client';

import { useMemo } from 'react';
import { useAuth } from './useAuth';
import { useMembers } from './useMembers';
import { usePersons } from './usePerson';
import { useRelationships } from './useRelationships';
import { useTreeDetails } from './useTree';
import { useTreePrivacy } from './useTreePrivacy';
import { useTreeStore } from '@/lib/stores/treeStore';
import { buildFamilyIndex } from '@/lib/tree/familyIndex';

/** The whole tree as this viewer may see it, for pages beside the tree page. */
export function useTreeWorkspace(treeId: string) {
  const { user } = useAuth();
  const { tree, loading: treeLoading, error: treeError } = useTreeDetails(treeId);
  const { loading: personsLoading, error: personsError } = usePersons(treeId);
  const { relationships, loading: relsLoading, error: relsError } = useRelationships(treeId);
  const { members, loading: membersLoading } = useMembers(treeId);
  const { persons } = useTreeStore();
  const privacy = useTreePrivacy(tree, members);
  const { getDisplayPersons } = privacy;
  const displayPersons = useMemo(() => getDisplayPersons(persons), [persons, getDisplayPersons]);
  const index = useMemo(() => buildFamilyIndex(displayPersons, relationships), [displayPersons, relationships]);
  const isOwner = Boolean(tree && tree.userId === user?.uid);
  const canEdit = isOwner || members.some((m) => m.userId === user?.uid && m.accessLevel === 'editor');
  return {
    user, tree, members, persons: displayPersons, relationships, index, canEdit, ...privacy,
    loading: treeLoading || personsLoading || relsLoading || (!isOwner && membersLoading),
    error: treeError || (persons.length === 0 ? personsError || relsError : null),
  };
}
