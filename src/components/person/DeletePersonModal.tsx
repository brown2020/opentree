'use client';

import { ConfirmModal } from '@/components/ui/Modal';
import type { Person } from '@/lib/types';

interface DeletePersonModalProps {
  person: Person | null;
  onClose: () => void;
  onConfirm: () => void;
  loading?: boolean;
  error?: string | null;
}

export function DeletePersonModal({ person, onClose, onConfirm, loading, error }: DeletePersonModalProps) {
  return (
    <ConfirmModal
      isOpen={!!person}
      onClose={onClose}
      onConfirm={onConfirm}
      title="Delete Person"
      message={`Are you sure you want to delete ${person?.firstName} ${person?.lastName}? This will also remove all their photos, documents, relationships, and timeline events.`}
      confirmLabel="Delete"
      variant="danger"
      loading={loading}
      error={error}
    />
  );
}
