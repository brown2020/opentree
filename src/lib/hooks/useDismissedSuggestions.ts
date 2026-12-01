'use client';

import { useCallback, useState } from 'react';

const storageKey = (treeId: string) => `opentree:dismissed:${treeId}`;

function read(treeId: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(storageKey(treeId));
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

/**
 * Data-quality suggestions the user marked "not a problem", kept in this
 * browser per tree. Nothing in the tree changes when a suggestion is
 * dismissed, so this needs no Firestore writes or rule changes.
 */
export function useDismissedSuggestions(treeId: string) {
  const [state, setState] = useState(() => ({ treeId, keys: read(treeId) }));
  const dismissed = state.treeId === treeId ? state.keys : read(treeId);

  const update = useCallback(
    (fn: (keys: Set<string>) => void) => {
      setState((prev) => {
        const keys = new Set(prev.treeId === treeId ? prev.keys : read(treeId));
        fn(keys);
        try {
          window.localStorage.setItem(storageKey(treeId), JSON.stringify([...keys]));
        } catch {
          // Storage full or disabled: the dismissal still applies for this visit.
        }
        return { treeId, keys };
      });
    },
    [treeId]
  );

  const dismiss = useCallback((key: string) => update((keys) => keys.add(key)), [update]);
  const restore = useCallback((key: string) => update((keys) => keys.delete(key)), [update]);
  const restoreAll = useCallback(() => update((keys) => keys.clear()), [update]);

  return { dismissed, dismiss, restore, restoreAll };
}
