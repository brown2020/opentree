'use client';

import { create } from 'zustand';
import type { CreditsSummary } from '@/lib/credits/handlers';
import { authFetch, readApi } from '@/lib/api/authFetch';

interface CreditsState {
  summary: CreditsSummary | null;
  loading: boolean;
  error: string | null;
  /** Reload balance, packs, costs, and purchase history from the server. */
  refresh: () => Promise<void>;
  reset: () => void;
}

/** The signed-in user's credits. The server is the source of truth; this only mirrors it for display. */
export const useCreditsStore = create<CreditsState>((set) => {
  let running: Promise<void> | null = null;
  let again = false;
  const load = async () => {
    set({ loading: true });
    try {
      do {
        again = false;
        const result = await readApi<CreditsSummary>(await authFetch('/api/credits'));
        if (result.ok) set({ summary: result.data, error: null });
        else set({ error: result.message });
      } while (again);
    } catch {
      set({ error: 'Could not load your credits.' });
    } finally {
      running = null;
      set({ loading: false });
    }
  };
  return {
    summary: null,
    loading: false,
    error: null,
    // An answer already on its way may be from before what just changed, so ask once more after it.
    refresh: () => {
      again = running !== null;
      return (running ??= load());
    },
    reset: () => set({ summary: null, error: null, loading: false }),
  };
});
