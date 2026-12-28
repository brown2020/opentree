import { NextRequest, NextResponse } from 'next/server';
import { getAiConfig } from '@/lib/ai/config';
import { RATE_LIMITS } from '@/lib/ai/budget';
import { firestoreUsageStore, verifyIdToken } from '@/lib/server/aiServerDeps';
import { getCreditSettings } from '@/lib/credits/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Whether the assistant is available, and (for signed-in users) this month's spend against the cap. */
export async function GET(request: NextRequest) {
  const config = getAiConfig();
  const base = {
    enabled: config.enabled,
    reason: config.reason,
    model: config.model,
    testModel: config.fakeModel,
    limits: { ...RATE_LIMITS, monthlyBudgetUsd: config.monthlyBudgetUsd },
  };
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!config.enabled || !token) return NextResponse.json(base, { headers: { 'Cache-Control': 'no-store' } });
  try {
    await verifyIdToken(token);
    const spentUsd = await firestoreUsageStore().monthSpent(Date.now());
    return NextResponse.json(
      { ...base, budget: { spentUsd, capUsd: config.monthlyBudgetUsd }, credits: { costs: getCreditSettings().costs } },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(base, { headers: { 'Cache-Control': 'no-store' } });
  }
}
