import { NextRequest, NextResponse } from 'next/server';
import { getAiConfig } from '@/lib/ai/config';
import { RATE_LIMITS } from '@/lib/ai/budget';
import { firestoreUsageStore, verifyIdToken } from '@/lib/server/aiServerDeps';
import { firestoreCreditStore } from '@/lib/server/creditStore';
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
    const { uid } = await verifyIdToken(token);
    const settings = getCreditSettings();
    const [spentUsd, balance] = await Promise.all([
      firestoreUsageStore().monthSpent(Date.now()),
      firestoreCreditStore(settings.freeCredits).balance(uid),
    ]);
    return NextResponse.json(
      { ...base, budget: { spentUsd, capUsd: config.monthlyBudgetUsd }, credits: { balance, costs: settings.costs } },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(base, { headers: { 'Cache-Control': 'no-store' } });
  }
}
