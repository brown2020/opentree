'use client';

const EMPTY_LIST: never[] = [];

import Link from 'next/link';
import { Modal } from '@/components/ui/Modal';
import { PersonForm } from './PersonForm';
import type { Person } from '@/lib/types';
import type { PersonSchemaFormData } from '@/lib/utils/validation';

interface AddPersonModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: PersonSchemaFormData) => Promise<void>;
  loading?: boolean;
  treeId: string;
  existingPersons?: Person[];
}

export function AddPersonModal({
  isOpen,
  onClose,
  onSubmit,
  loading,
  treeId,
  existingPersons = EMPTY_LIST,
}: AddPersonModalProps) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Add Person to Tree" size="lg">
      <p className="mb-5 text-sm text-gray-600 dark:text-gray-300">
        Have photos, letters, or a story to tell? <Link href={`/tree/${treeId}/add`} className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">Add everything at once</Link>
      </p>
      <PersonForm
        onSubmit={onSubmit}
        onCancel={onClose}
        loading={loading}
        treeId={treeId}
        existingPersons={existingPersons}
      />
    </Modal>
  );
}
