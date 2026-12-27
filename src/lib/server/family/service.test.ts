import { describe, expect, it, vi } from 'vitest';
import type { CreditStore } from '@/lib/credits/payments';
import { memoryUsage } from '@/lib/researcher/testkit';
import type { ResearcherConfig } from '@/lib/researcher/config';
import { childOf, person } from '@/lib/research/testkit';
import { paidCall, type PaidDeps } from './paid';
import { familyRequestSchema, handleFamilyRequest, type FamilyDeps } from './service';

function credits(start: number) {
  let balance = start;
  const held = new Map<string, number>();
  const giveBack = (key: string, amount: number) => { held.delete(key); balance += amount; return amount; };
  return {
    left: () => balance,
    store: {
      balance: async () => balance,
      debit: async (_uid: string, amount: number, key: string) => {
        if (amount > balance) return { ok: false, balance };
        balance -= amount; held.set(key, amount);
        return { ok: true, balance };
      },
      refund: async (_uid: string, key: string) => held.has(key) && (giveBack(key, held.get(key)!), true),
      settleDebit: async (_uid: string, key: string, used: number) => (held.has(key) ? giveBack(key, held.get(key)! - used) : 0),
    } as unknown as CreditStore,
  };
}
const config = { fakeModel: true, creditsPerUsd: 200, monthlyBudgetUsd: 20 } as ResearcherConfig;
const setup = (balance = 100, limit = 20) => { const c = credits(balance); return { c, deps: { credits: c.store, usage: memoryUsage(limit), config } as PaidDeps }; };

describe('paid work', () => {
  it('charges what was used and gives the rest back', async () => {
    const { c, deps } = setup();
    const result = await paidCall('u', 30, deps, async (meter) => { meter.addUsd(0.021, undefined); return 'done'; });
    expect(result).toMatchObject({ ok: true, value: 'done', charged: 5, balance: 95 });
    expect(c.left()).toBe(95);
  });

  it('charges nothing when the work fails', async () => {
    const { c, deps } = setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await paidCall('u', 30, deps, async () => { throw new Error('no'); })).ok).toBe(false);
    expect(c.left()).toBe(100);
  });

  it('does not start without enough credits or without budget', async () => {
    const work = vi.fn(async () => 'x');
    expect(await paidCall('u', 30, setup(10).deps, work)).toMatchObject({ ok: false, status: 402 });
    const poor = setup(100, 0.01);
    expect(await paidCall('u', 30, poor.deps, work)).toMatchObject({ ok: false, status: 429 });
    expect(poor.c.left()).toBe(100);
    expect(work).not.toHaveBeenCalled();
  });
});

describe('family material requests', () => {
  /** A tree owned by `owner`, with one editor and one viewer. */
  const db = { collection: () => ({ doc: () => ({ get: async () => ({ exists: true, get: () => 'owner', ref: { collection: () => ({ doc: (uid: string) => ({ get: async () => ({ exists: uid === 'editor' || uid === 'viewer', get: () => uid }) }) }) } }) }) }) } as unknown as FamilyDeps['db'];
  const send = (uid: string, body: unknown, bytes: Uint8Array | null = null) => { const { c, deps } = setup(); return handleFamilyRequest(uid, familyRequestSchema.parse(body), bytes, { ...deps, db }).then((result) => ({ result, left: c.left() })); };
  const read = { action: 'read', treeId: 't', text: 'My father Silas Harrow was born in 1861 in Dunmore.' };

  it('serves the owner and editors only', async () => {
    expect((await send('owner', read)).result.ok).toBe(true);
    expect((await send('editor', read)).result.ok).toBe(true);
    for (const uid of ['viewer', 'stranger']) expect(await send(uid, read)).toMatchObject({ result: { ok: false, status: 403 }, left: 100 });
  });

  it('refuses FamilySearch pages, and files that are not what they claim, before anything is paid', async () => {
    expect(await send('owner', { ...read, text: 'From https://www.familysearch.org/tree/person/details/ABCD-123' })).toMatchObject({ result: { ok: false, status: 422 }, left: 100 });
    const html = new TextEncoder().encode('<html><script>alert(1)</script></html>');
    expect(await send('owner', { action: 'read', treeId: 't' }, html)).toMatchObject({ result: { ok: false, status: 415 }, left: 100 });
    expect(await send('owner', { action: 'restore', treeId: 't', colorize: false }, new TextEncoder().encode('%PDF-1.7'))).toMatchObject({ result: { ok: false, status: 415 }, left: 100 });
  });
});

describe('things made from the tree', () => {
  const db = { collection: () => ({ doc: () => ({ get: async () => ({ exists: true, get: () => 'owner', ref: { collection: () => ({ doc: (uid: string) => ({ get: async () => ({ exists: uid === 'viewer', get: () => uid }) }) }) } }) }) }) } as unknown as FamilyDeps['db'];
  const silas = person('silas', 'Silas', 'Harrow', { birthDateText: '1861', birthPlace: 'Dunmore', deathDateText: '1930' });
  const ann = person('ann', 'Ann', 'Harrow', { isLiving: true });
  const matched = person('r-fs-1', 'Amos', 'Harrow', { deathDateText: '1890' });
  const load = async (_tree: string, focusId: string) => (focusId === 'gone' ? null : { focusId, persons: [silas, ann, matched], genealogy: new Map(), relationships: [childOf('silas', 'ann')], sources: [] });
  const send = async (uid: string, body: object) => { const { c, deps } = setup(); return { result: await handleFamilyRequest(uid, familyRequestSchema.parse({ treeId: 't', ...body }), null, { ...deps, db, load }), left: c.left() }; };
  const each = [{ action: 'story' }, { action: 'picture', scene: 'A mill', look: 'Soft' }, { action: 'narrate', text: 'Silas kept bees.' }];

  it('are made for editors, about people who have died', async () => {
    for (const body of each) {
      expect((await send('owner', { ...body, personId: 'silas' })).result.ok, body.action).toBe(true);
      expect(await send('viewer', { ...body, personId: 'silas' })).toMatchObject({ result: { status: 403 }, left: 100 });
    }
  });

  it('are never made about living people, people from FamilySearch, or people who are gone', async () => {
    for (const body of each) {
      expect(await send('owner', { ...body, personId: 'ann' })).toMatchObject({ result: { status: 422 }, left: 100 });
      expect(await send('owner', { ...body, personId: 'r-fs-1' })).toMatchObject({ result: { status: 422 }, left: 100 });
      expect(await send('owner', { ...body, personId: 'gone' })).toMatchObject({ result: { status: 404 }, left: 100 });
    }
  });
});
