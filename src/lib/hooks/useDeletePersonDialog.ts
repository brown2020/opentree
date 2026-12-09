'use client';

import { useState } from 'react';
import type { Person } from '@/lib/types';

/**
 * State for the Delete Person confirm dialog. `remove` is `usePersons().remove`,
 * which deletes the person, their relationships, media, and timeline.
 */
export function useDeletePersonDialog(
  remove: (personId: string) => Promise<boolean>,
  onDeleted?: (person: Person) => void
) {
  const [target, setTarget] = useState<Person | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const request = (person: Person | null) => {
    setError(null);
    setTarget(person);
  };

  const confirm = async () => {
    if (!target || isDeleting) return;
    setIsDeleting(true);
    setError(null);
    const deleted = await remove(target.id);
    setIsDeleting(false);
    if (!deleted) {
      setError(`Could not delete ${target.firstName} ${target.lastName}. Check your connection and try again.`);
      return;
    }
    setTarget(null);
    onDeleted?.(target);
  };

  return { target, request, confirm, isDeleting, error };
}
