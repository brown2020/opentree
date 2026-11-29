'use client';

import { usePersonDetails } from './usePerson';
import { useTreeDetails } from './useTree';
import { useMembers } from './useMembers';
import { useTreePrivacy } from './useTreePrivacy';
import { useAuth } from './useAuth';

/**
 * A person as the current viewer may see them (living people anonymized for
 * non-editors), plus whether the viewer can edit the tree.
 */
export function useViewerPerson(treeId: string | null, personId: string | null) {
  const { user } = useAuth();
  const { person: rawPerson, loading: personLoading, refetch } = usePersonDetails(treeId, personId);
  const { tree, loading: treeLoading } = useTreeDetails(treeId);
  const { members } = useMembers(treeId);
  const { getDisplayPerson, canViewFullPerson } = useTreePrivacy(tree, members);
  const canEdit =
    !!tree &&
    !!user &&
    (tree.userId === user.uid ||
      members.some((m) => m.userId === user.uid && m.accessLevel === 'editor'));

  return {
    person: rawPerson ? getDisplayPerson(rawPerson) : null,
    rawPerson,
    tree,
    canEdit,
    canViewFull: rawPerson ? canViewFullPerson(rawPerson) : false,
    loading: personLoading || treeLoading,
    refetch,
  };
}
