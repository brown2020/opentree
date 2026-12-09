'use client';

import { Suspense, useState } from 'react';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { usePersons } from '@/lib/hooks/usePerson';
import { useViewerPerson } from '@/lib/hooks/useViewerPerson';
import { PersonForm } from '@/components/person/PersonForm';
import { DeletePersonModal } from '@/components/person/DeletePersonModal';
import { Button } from '@/components/ui/Button';
import { useDeletePersonDialog } from '@/lib/hooks/useDeletePersonDialog';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import type { PersonSchemaFormData } from '@/lib/utils/validation';

function EditPersonContent() {
  const params = useParams()!;
  const searchParams = useSearchParams()!;
  const router = useRouter();
  const personId = params.personId as string;
  const treeId = searchParams.get('tree');

  const { rawPerson: person, canEdit, loading } = useViewerPerson(treeId, personId);
  const { update, remove } = usePersons(treeId);
  const [isSaving, setIsSaving] = useState(false);
  const deleteDialog = useDeletePersonDialog(remove, () => router.replace(`/tree/${treeId}`));

  const handleSubmit = async (data: PersonSchemaFormData) => {
    if (!treeId) return;
    setIsSaving(true);
    try {
      await update(personId, data);
      router.push(`/person/${personId}?tree=${treeId}`);
    } catch {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    router.push(`/person/${personId}?tree=${treeId}`);
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  if (!person || !treeId || !canEdit) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center">
        <p className="text-gray-500 dark:text-gray-400">Person not found</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      {/* Back link */}
      <Link
        href={`/person/${personId}?tree=${treeId}`}
        className="mb-6 inline-flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
      >
        <svg
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M15 19l-7-7 7-7"
          />
        </svg>
        Back to {person.firstName}
      </Link>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
          Edit {person.firstName} {person.lastName}
        </h1>
        <Button variant="danger" size="sm" onClick={() => deleteDialog.request(person)}>
          Delete Person
        </Button>
      </div>

      <div className="rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800">
        <PersonForm
          person={person}
          onSubmit={handleSubmit}
          onCancel={handleCancel}
          loading={isSaving}
        />
      </div>

      <DeletePersonModal
        person={deleteDialog.target}
        onClose={() => deleteDialog.request(null)}
        onConfirm={deleteDialog.confirm}
        loading={deleteDialog.isDeleting}
        error={deleteDialog.error}
      />
    </div>
  );
}

export default function EditPersonPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[50vh] items-center justify-center">
          <LoadingSpinner size="lg" />
        </div>
      }
    >
      <EditPersonContent />
    </Suspense>
  );
}
