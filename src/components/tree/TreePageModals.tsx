'use client';

import type { UiCtx } from '@/lib/types/uiCtx';

import { DeletePersonModal } from '@/components/person/DeletePersonModal';
import { AddPersonModal } from '@/components/person/AddPersonModal';
import { AddRelationshipModal } from '@/components/tree/AddRelationshipModal';
import { TreeSettingsModal } from '@/components/tree/TreeSettingsModal';
import { RelationshipCalculatorModal } from '@/components/tree/RelationshipCalculatorModal';

export function TreePageModals({ ctx }: { ctx: UiCtx }) {
  const {
    activityOpen,
    addMember,
    addModalOpen,
    addRel,
    calcOpen,
    create,
    deletePerson,
    deleteError,
    displayPersons,
    effectiveRoot,
    familyIndex,
    homeId,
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
  return (
    <>
      {/* Modals */}
      <AddPersonModal
        isOpen={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onSubmit={handleAddPerson}
        loading={isAdding}
        treeId={treeId}
        existingPersons={persons}
      />

      <DeletePersonModal
        person={deletePerson}
        onClose={() => setDeletePerson(null)}
        onConfirm={handleDeletePerson}
        loading={isDeleting}
        error={deleteError}
      />

      {relPerson && (
        <AddRelationshipModal
          isOpen={relModalOpen}
          onClose={() => {
            setRelModalOpen(false);
            setRelPerson(null);
          }}
          person={relPerson}
          allPersons={persons}
          existingRelationships={relationships}
          onAdd={handleAddRelationship}
          loading={isAddingRel}
        />
      )}

      <TreeSettingsModal
        key={String(settingsOpen)}
        isOpen={!!settingsOpen}
        initialTab={settingsOpen === 'gedcom' ? 'gedcom' : undefined}
        onClose={() => setSettingsOpen(false)}
        tree={tree}
        persons={persons}
        relationships={relationships}
        members={members}
        invites={invites}
        onUpdateTree={handleUpdateTree}
        onAddMember={addMember}
        onRemoveMember={removeMember}
        onRevokeInvite={revokeInvite}
        onUpdateMemberRole={updateMemberRole}
        onCommitGedcomImport={handleCommitGedcomImport}
        isOwner={isOwner}
      />

      <RelationshipCalculatorModal
        isOpen={calcOpen}
        onClose={() => setCalcOpen(false)}
        persons={displayPersons}
        relationships={relationships}
        index={familyIndex}
        homeId={homeId}
        initialPersonId={selectedPersonId}
        treeId={treeId}
        getLifespanLabel={getLifespanLabel}
      />
    </>
  );
}
