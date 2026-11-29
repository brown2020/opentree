'use client';

import { useEffect, useState } from 'react';
import { getPersonGenealogy } from '@/lib/firebase/genealogy';
import type { PersonGenealogy } from '@/lib/types/genealogy';

/** Imported genealogy detail for one person; skipped when the viewer may not see it. */
export function usePersonGenealogy(treeId: string | null, personId: string | null, enabled: boolean) {
  const [genealogy, setGenealogy] = useState<PersonGenealogy | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const key = treeId && personId && enabled ? `${treeId}/${personId}` : null;

  useEffect(() => {
    if (!key || !treeId || !personId) return;
    let cancelled = false;
    getPersonGenealogy(treeId, personId)
      .then((g) => {
        if (cancelled) return;
        setGenealogy(g);
        setLoadedKey(key);
      })
      .catch(() => {
        if (cancelled) return;
        setGenealogy(null);
        setLoadedKey(key);
      });
    return () => {
      cancelled = true;
    };
  }, [key, treeId, personId]);

  return {
    genealogy: key && loadedKey === key ? genealogy : null,
    loading: key !== null && loadedKey !== key,
  };
}
