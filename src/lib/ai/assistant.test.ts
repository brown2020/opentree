import { describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import { runAssistant, type AssistantDeps, type UsageStore } from './assistant';
import { EMPTY_MONTH, EMPTY_USER, committedUsd, reserve, settle, type MonthUsage, type UserUsage } from './budget';
import { getAiConfig } from './config';
import { fixtureInput, FIXTURE_NOW } from './testFixture';
import { memoryCreditStore } from '@/lib/credits/memoryStore';

function memoryUsage(start: Partial<MonthUsage> = {}): UsageStore & { month: MonthUsage; users: Map<string, UserUsage> } {
  const store = { month: { ...EMPTY_MONTH, ...start }, users: new Map<string, UserUsage>() };
  return Object.assign(store, {
    async reserve({ uid, requestId, maxCostUsd, capUsd, now }: Parameters<UsageStore['reserve']>[0]) {
      const r = reserve({ month: store.month, user: store.users.get(uid) ?? EMPTY_USER, requestId, maxCostUsd, capUsd, now });
      if (r.ok) {
        store.month = r.month;
        store.users.set(uid, r.user);
      }
      return r;
    },
    async settle({ uid, requestId, costUsd, inputTokens, outputTokens }: Parameters<UsageStore['settle']>[0]) {
      const r = settle({ month: store.month, user: store.users.get(uid) ?? EMPTY_USER, requestId, costUsd, inputTokens, outputTokens });
      store.month = r.month;
      store.users.set(uid, r.user);
      return { monthSpentUsd: r.month.costUsd };
    },
    async monthSpent(now: number) {
      return committedUsd(store.month, now);
    },
  });
}

function jsonModel(output: unknown, captured: { prompt?: string } = {}) {
  return new MockLanguageModelV4({
    doGenerate: async (options) => {
      captured.prompt = JSON.stringify(options.prompt);
      return {
        content: [{ type: 'text', text: JSON.stringify(output) }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: {
          inputTokens: { total: 4000, noCache: 4000, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 500, text: 500, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
}

const enabled = getAiConfig({ AI_GATEWAY_API_KEY: 'test', FIREBASE_ADMIN_CLIENT_EMAIL: 'x', FIREBASE_ADMIN_PRIVATE_KEY: 'y' });

function deps(overrides: Partial<AssistantDeps> = {}, model = jsonModel({ answer: 'Born in Cork [F1].', confidence: 'high', citations: ['F1'], uncertainties: [], answeredFromTree: true })): AssistantDeps & { usage: ReturnType<typeof memoryUsage> } {
  return {
    config: enabled,
    verifyToken: async (t) => {
      if (t !== 'good' && t !== 'unverified' && t !== 'viewer') throw new Error('bad token');
      return { uid: t === 'viewer' ? 'v1' : 'u1', emailVerified: t !== 'unverified' };
    },
    getRole: async (_tree, uid) => (uid === 'u1' ? 'owner' : 'viewer'),
    loadData: async (_tree, personId) => (personId === 'missing' ? null : fixtureInput(personId)),
    usage: memoryUsage(),
    modelFor: () => model,
    now: () => FIXTURE_NOW.getTime(),
    ...overrides,
  } as AssistantDeps & { usage: ReturnType<typeof memoryUsage> };
}

const ask = { treeId: 't1', personId: 'I1', mode: 'ask', question: 'Where was John born?' };

describe('runAssistant guards', () => {
  it('is off when not configured', async () => {
    const res = await runAssistant('Bearer good', ask, deps({ config: getAiConfig({}) }));
    expect(res).toMatchObject({ status: 503, body: { code: 'disabled' } });
  });

  it('requires a valid, verified token', async () => {
    expect((await runAssistant(null, ask, deps())).status).toBe(401);
    expect((await runAssistant('Bearer forged', ask, deps())).body).toMatchObject({ code: 'invalid_token' });
    expect((await runAssistant('Bearer unverified', ask, deps())).body).toMatchObject({ code: 'email_unverified' });
  });

  it('allows only owners and editors', async () => {
    const d = deps();
    const res = await runAssistant('Bearer viewer', ask, d);
    expect(res).toMatchObject({ status: 403, body: { code: 'forbidden' } });
    expect(Object.keys(d.usage.month.reservations)).toHaveLength(0);
  });

  it('validates input and refuses living or unknown people before spending', async () => {
    expect((await runAssistant('Bearer good', { ...ask, question: '  ' }, deps())).status).toBe(400);
    expect((await runAssistant('Bearer good', { ...ask, mode: 'hack' }, deps())).status).toBe(400);
    expect((await runAssistant('Bearer good', { ...ask, personId: 'missing' }, deps())).status).toBe(404);
    const d = deps();
    expect((await runAssistant('Bearer good', { ...ask, personId: 'I5' }, d)).body).toMatchObject({ code: 'living_person' });
    expect(d.usage.month.costUsd).toBe(0);
  });
});

describe('runAssistant answers', () => {
  it('answers with cited facts, records cost, and never sends living details to the model', async () => {
    const captured: { prompt?: string } = {};
    const d = deps({}, jsonModel({ answer: 'He was born in Cork on 12 Mar 1850 [F1, F99].', confidence: 'high', citations: ['F1', 'F99'], uncertainties: [], answeredFromTree: true }, captured));
    const res = await runAssistant('Bearer good', ask, d);
    expect(res.status).toBe(200);
    if (res.status !== 200 || !('mode' in res.body)) throw new Error('expected success');
    expect((res.body.result as { citations: string[] }).citations).toEqual(['F1']);
    expect(res.body.cited.F1.text).toMatch(/John William Brown: Birth — 12 Mar 1850, Cork/);
    expect(res.body.cited.F1.personIds).toEqual(['I1']);
    expect(res.body.warnings).toEqual([{ where: 'Answer', unverified: [], unknownIds: ['F99'] }]);
    expect(res.body.livingWithheld).toBe(1);
    expect(res.body.usage.costUsd).toBeCloseTo(4000 * 0.000002 + 500 * 0.00001);
    expect(d.usage.month.requests).toBe(1);
    expect(Object.keys(d.usage.month.reservations)).toHaveLength(0);
    expect(captured.prompt).toContain('Where was John born?');
    expect(captured.prompt).not.toMatch(/Zoe|Quill|1990|Austin/);
  });

  it('flags invented details in a polished story', async () => {
    const story = { title: 'John', paragraphs: [{ text: 'John sailed from Liverpool in 1847 [F1].', citations: ['F1'] }], uncertainties: [] };
    const res = await runAssistant('Bearer good', { treeId: 't1', personId: 'I1', mode: 'story' }, deps({}, jsonModel(story)));
    if (res.status !== 200 || !('mode' in res.body)) throw new Error('expected success');
    expect(res.body.warnings[0].unverified).toEqual(expect.arrayContaining(['Liverpool', '1847']));
  });

  it('returns research steps', async () => {
    const research = { summary: 'Birth is moderately sourced [F1].', steps: [{ title: 'Find the 1880 census', why: 'Confirms residence [F2].', recordTypes: ['US federal census 1880'], where: 'FamilySearch', priority: 'high', citations: ['F2'] }], uncertainties: [] };
    const res = await runAssistant('Bearer good', { treeId: 't1', personId: 'I1', mode: 'research' }, deps({}, jsonModel(research)));
    expect(res.status).toBe(200);
  });
});

describe('runAssistant limits and errors', () => {
  it('refuses once the monthly cap is reached', async () => {
    const d = deps({ usage: memoryUsage({ costUsd: 19.999 }) });
    const res = await runAssistant('Bearer good', ask, d);
    expect(res).toMatchObject({ status: 429, body: { code: 'budget_exhausted' } });
  });

  it('rate-limits a user', async () => {
    const d = deps();
    for (let i = 0; i < 5; i++) expect((await runAssistant('Bearer good', ask, d)).status).toBe(200);
    const res = await runAssistant('Bearer good', ask, d);
    expect(res).toMatchObject({ status: 429, body: { code: 'rate_limited' } });
  });

  it('releases the hold and maps provider errors', async () => {
    const failing = new MockLanguageModelV4({
      doGenerate: async () => {
        throw Object.assign(new Error('Too many requests'), { statusCode: 429 });
      },
    });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const d = deps({}, failing);
    const res = await runAssistant('Bearer good', ask, d);
    spy.mockRestore();
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ code: expect.stringMatching(/rate_limited|ai_error/) });
    expect(Object.keys(d.usage.month.reservations)).toHaveLength(0);
    expect(d.usage.month.costUsd).toBe(0);
  });

  it('reports unreadable model output', async () => {
    const res = await runAssistant('Bearer good', ask, deps({}, jsonModel({ wrong: true })));
    expect(res).toMatchObject({ status: 502, body: { code: 'bad_output' } });
  });
});

describe('runAssistant credits', () => {
  const costs = { ask: 10, research: 15, story: 20 };

  it('charges credits per request and reports the balance', async () => {
    const store = memoryCreditStore(25);
    const d = deps({ credits: { store, costs } });
    const res = await runAssistant('Bearer good', ask, d);
    if (res.status !== 200 || !('mode' in res.body)) throw new Error('expected success');
    expect(res.body.credits).toEqual({ charged: 10, balance: 15 });
    const second = await runAssistant('Bearer good', { treeId: 't1', personId: 'I1', mode: 'story' }, d);
    expect(second).toMatchObject({ status: 402, body: { code: 'insufficient_credits', balance: 15, cost: 20 } });
    expect(store.balances.get('u1')).toBe(15);
  });

  it('refunds credits when the model fails or the monthly cap blocks the request', async () => {
    const store = memoryCreditStore(100);
    const failing = new MockLanguageModelV4({ doGenerate: async () => { throw Object.assign(new Error('boom'), { statusCode: 500 }); } });
    expect((await runAssistant('Bearer good', ask, deps({ credits: { store, costs } }, failing))).status).toBe(502);
    expect(store.balances.get('u1')).toBe(100);
    const capped = await runAssistant('Bearer good', ask, deps({ credits: { store, costs }, usage: memoryUsage({ costUsd: 19.999 }) }));
    expect(capped).toMatchObject({ status: 429, body: { code: 'budget_exhausted' } });
    expect(store.balances.get('u1')).toBe(100);
  });

  it('does not charge viewers, unknown people, or living people', async () => {
    const store = memoryCreditStore(100);
    await runAssistant('Bearer viewer', ask, deps({ credits: { store, costs } }));
    await runAssistant('Bearer good', { ...ask, personId: 'missing' }, deps({ credits: { store, costs } }));
    await runAssistant('Bearer good', { ...ask, personId: 'I5' }, deps({ credits: { store, costs } }));
    expect(store.balances.get('u1') ?? 100).toBe(100);
    expect(store.ledger.size).toBe(0);
  });
});
