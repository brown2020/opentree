'use client';

import { useCallback, useEffect, useState } from 'react';
import { auth } from '@/lib/firebase/config';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import type { AssistantSuccess } from '@/lib/ai/assistant';
import type { AssistantMode } from '@/lib/ai/prompts';

export interface AiStatus {
  enabled: boolean;
  reason: string | null;
  model: string;
  testModel?: boolean;
  limits: { perMinute: number; perDay: number; monthlyBudgetUsd: number };
  budget?: { spentUsd: number; capUsd: number };
  credits?: { balance: number; costs: Record<AssistantMode, number> };
}

export interface AiError {
  code: string;
  message: string;
}

async function authHeader(): Promise<Record<string, string>> {
  const token = await auth?.currentUser?.getIdToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Status and requests for the AI research assistant (server routes under /api/ai). */
export function useAiAssistant() {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [pending, setPending] = useState<AssistantMode | null>(null);
  const [results, setResults] = useState<Partial<Record<AssistantMode, AssistantSuccess>>>({});
  const [error, setError] = useState<AiError | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/status', { headers: await authHeader(), cache: 'no-store' });
      if (!res.ok) throw new Error(`Status ${res.status}`);
      setStatus((await res.json()) as AiStatus);
      setStatusError(null);
    } catch {
      setStatusError('Could not reach the AI assistant.');
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const run = useCallback(
    async (input: { treeId: string; personId: string; mode: AssistantMode; question?: string; draft?: string }) => {
      setPending(input.mode);
      setError(null);
      try {
        const res = await fetch('/api/ai/assistant', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
          body: JSON.stringify(input),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok || !body) {
          setError({ code: body?.code ?? 'error', message: body?.message ?? 'Something went wrong. Please try again.' });
          if (typeof body?.balance === 'number') {
            const balance = body.balance as number;
            setStatus((s) => (s?.credits ? { ...s, credits: { ...s.credits, balance } } : s));
            useCreditsStore.getState().setBalance(balance);
          }
          return;
        }
        const success = body as AssistantSuccess;
        setResults((r) => ({ ...r, [input.mode]: success }));
        setStatus((s) =>
          s
            ? {
                ...s,
                budget: { spentUsd: success.usage.monthSpentUsd, capUsd: success.usage.capUsd },
                ...(success.credits && s.credits ? { credits: { ...s.credits, balance: success.credits.balance } } : {}),
              }
            : s
        );
        if (success.credits) useCreditsStore.getState().setBalance(success.credits.balance);
      } catch {
        setError({ code: 'network', message: 'Could not reach the server. Check your connection and try again.' });
      } finally {
        setPending(null);
      }
    },
    []
  );

  return { status, statusError, pending, results, error, run, refreshStatus };
}
