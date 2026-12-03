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
  /** Update the balance after the server reports a new one (assistant request, purchase). */
  setBalance: (balance: number) => void;
  reset: () => void;
}

/** The signed-in user's credits. The server is the source of truth; this only mirrors it for display. */
export const useCreditsStore = create<CreditsState>((set, get) => ({
  summary: null,
  loading: false,
  error: null,
  refresh: async () => {
    if (get().loading) return;
    set({ loading: true });
    try {
      const result = await readApi<CreditsSummary>(await authFetch('/api/credits'));
      if (result.ok) set({ summary: result.data, error: null });
      else set({ error: result.message });
    } catch {
      set({ error: 'Could not load your credits.' });
    } finally {
      set({ loading: false });
    }
  },
  setBalance: (balance) => {
    const summary = get().summary;
    if (summary) set({ summary: { ...summary, balance } });
  },
  reset: () => set({ summary: null, error: null, loading: false }),
}));
