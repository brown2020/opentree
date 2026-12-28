/**
 * Credits and long research runs against the Firestore emulator: what the
 * unit tests check in memory must also hold in real transactions.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import type { CreditStore, PaymentState } from '@/lib/credits/payments';
import type { ResearcherConfig } from '@/lib/researcher/config';
import type { RunRecord } from '@/lib/researcher/types';
import type { ResearchRequest, ServiceDeps } from '@/lib/server/researcher/service';

const PROJECT = process.env.GCLOUD_PROJECT ?? 'demo-opentree';
if (!PROJECT.startsWith('demo-')) throw new Error(`Refusing to run against "${PROJECT}".`);
Object.assign(process.env, { NEXT_PUBLIC_FIREBASE_PROJECT_ID: PROJECT, FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080' });

const RUN = Date.now().toString(36);
const UID = `buyer-${RUN}`;
const TREE = `credits-tree-${RUN}`;
const config = { creditsPerUsd: 200, monthlyBudgetUsd: 20 } as ResearcherConfig;

let db: Firestore;
let credits: CreditStore;
let server: { service: typeof import('@/lib/server/researcher/service'); runs: typeof import('@/lib/server/researcher/runStore') };
const pack = (uid: string, over: Partial<PaymentState> = {}): PaymentState => ({ paymentIntentId: `pi_${uid.replace(/\W/g, '')}`, userId: uid, amountCents: 9999, currency: 'usd', credits: 10_000, live: true, refundedCents: 0, disputed: false, ...over });
const wallet = async (uid = UID) => (await db.doc(`users/${uid}/billing/credits`).get()).data()!;

beforeAll(async () => {
  db = (await import('@/lib/server/firebaseAdmin')).adminDb();
  credits = (await import('@/lib/server/creditStore')).firestoreCreditStore(db);
  server = { service: await import('@/lib/server/researcher/service'), runs: await import('@/lib/server/researcher/runStore') };
  const tree = db.collection('trees').doc(TREE);
  await tree.set({ userId: UID, name: 'Credits', memberIds: ['editor'], isPublic: false });
  await tree.collection('members').doc('editor').set({ accessLevel: 'editor' });
  await tree.collection('persons').doc('silas').set({ firstName: 'Silas', lastName: 'Harrow', gender: 'male', isLiving: false });
  await tree.collection('persons').doc('silas').collection('restricted').doc('profile').set({ treeId: TREE, birthDateText: '1861', deathDateText: '1930' });
});
afterAll(async () => { await db.recursiveDelete(db.collection('trees').doc(TREE)); });

describe('credits in Firestore', () => {
  it('grants one payment once, from many confirmations at the same moment', async () => {
    const uid = `many-${RUN}`;
    const results = await Promise.all([1, 2, 3, 4].map(() => credits.syncPayment(pack(uid), 'confirm')));
    expect(results.filter((r) => r.status === 'granted')).toHaveLength(1);
    expect(await credits.funds(uid)).toMatchObject({ balance: 11_000, paid: 10_000 });
    expect((await credits.recentPayments(uid, 5))[0]).toMatchObject({ credits: 10_000, mode: 'live' });
  });

  it('never takes more than there is, and leaves no trace of finished holds', async () => {
    const uid = `race-${RUN}`;
    const taken = await Promise.all([1, 2, 3, 4].map((i) => credits.debit(uid, 400, `r${i}`, { usd: 2, maxCapped: Infinity })));
    expect(taken.filter((t) => t.ok)).toHaveLength(2);
    await Promise.all([1, 2, 3, 4].map((i) => credits.refund(uid, `r${i}`)));
    expect(await wallet(uid)).toMatchObject({ credits: 1000, holds: {} });
  });

  it('reads balances the older version of the app saved', async () => {
    const uid = `old-${RUN}`;
    await db.doc(`users/${uid}/billing/credits`).set({ credits: 10_700, purchased: 10_000, spent: 300, freeCredits: 1000 });
    const old = { amountCents: 9999, credits: 10_000, source: 'webhook' };
    const { paymentIntentId } = pack(uid);
    await db.doc(`payments/${paymentIntentId}`).set({ ...old, paymentIntentId, userId: uid });
    await db.doc(`users/${uid}/payments/${paymentIntentId}`).set({ ...old, paymentIntentId, createdAt: new Date() });
    expect(await credits.funds(uid)).toMatchObject({ balance: 10_700, paid: 0, unverified: 10_000 });
    await credits.syncPayment(pack(uid), 'confirm');
    expect(await credits.funds(uid)).toMatchObject({ balance: 10_700, paid: 10_000, unverified: 0 });
    expect(await wallet(uid)).toMatchObject({ freeCredits: 1000 });
  });
});

describe('a long run on bought credits', () => {
  const dispatched: string[] = [];
  let spent = 20;
  const send = (request: Partial<ResearchRequest> & { action: ResearchRequest['action'] }, uid = UID) => server.service.handleResearchRequest(uid, { treeId: TREE, ...request } as ResearchRequest, {
    db, credits, config, usage: { monthSpent: async () => spent } as unknown as ServiceDeps['usage'], dispatch: async (id) => { dispatched.push(id); },
  });
  const start = (depth: string) => send({ action: 'start', personId: 'silas', depth } as never);
  const current = async () => (await db.collection('aiResearch').where('treeId', '==', TREE).orderBy('startedAt', 'desc').limit(1).get()).docs[0].data() as RunRecord;
  /** A worker that spends `usd` of bought credits and then does what was asked of the run. */
  const work = async (usd: number, status: RunRecord['status']) => {
    const store = server.runs.firestoreRunStore(db, credits, (await current()).runId);
    const run = await store.claim('w', 60_000);
    if (!run || run === 'busy') throw new Error('not claimed');
    run.spentUsd += usd;
    if (run.paid) run.paid.spentUsd += usd;
    const { pause, stop } = await store.save(run, []);
    run.creditsUsed = (run.usedBefore ?? 0) + usd * 200;
    await store.finish({ ...run, status });
    return { pause, stop };
  };

  it('does not start on free credits once the monthly allowance is used up', async () => {
    expect(await start('quick')).toMatchObject({ status: 429, body: { code: 'budget' } });
    expect(await credits.balance(UID)).toBe(1000);
  });

  it('starts, pauses with the unused credits back, and goes on', async () => {
    await credits.syncPayment(pack(UID), 'webhook');
    expect(await start('branches')).toMatchObject({ status: 200, body: { balance: 6000 } });
    expect(await start('quick')).toMatchObject({ status: 409, body: { code: 'running' } });
    expect(await current()).toMatchObject({ creditsLimit: 5000, paid: { credits: 5000, usd: 25 } });

    await send({ action: 'pause' });
    expect(await work(5, 'paused')).toEqual({ pause: true, stop: false });
    expect(await current()).toMatchObject({ status: 'paused', creditsUsed: 1000 });
    expect(await credits.funds(UID)).toMatchObject({ balance: 10_000, paid: 9000 });
    expect(await start('quick')).toMatchObject({ status: 409, body: { code: 'paused' } });
    expect(await send({ action: 'resume' }, 'editor')).toMatchObject({ status: 403, body: { code: 'not_yours' } });
    expect(await send({ action: 'resume' })).toMatchObject({ status: 200, body: { running: true, balance: 6000 } });
    expect(await current()).toMatchObject({ status: 'running', creditsLimit: 5000, usedBefore: 1000, spentUsd: 0, paid: { credits: 4000, spentUsd: 0 } });
    // To start, to close the run for the pause since no worker had it, and to go on.
    expect(dispatched).toHaveLength(3);
  });

  it('gives credits back when its worker died before it could, and only once', async () => {
    const { runId } = await current();
    await work(2, 'finished');
    expect(await credits.balance(UID)).toBe(9600);
    expect((await wallet()).holds).toEqual({});
    await server.runs.firestoreRunStore(db, credits, runId).claim('late', 60_000);
    expect(await credits.balance(UID)).toBe(9600);
    expect((await wallet()).fundsUsd).toBeCloseTo(99.99 - 7);
  });

  it('closes a paused run when stopped, without a worker', async () => {
    await start('deep');
    await send({ action: 'pause' });
    await work(1, 'paused');
    expect(await send({ action: 'stop' })).toMatchObject({ status: 200, body: { running: false } });
    expect(await current()).toMatchObject({ status: 'finished', reason: 'stopped' });
    expect(await send({ action: 'resume' })).toMatchObject({ body: { running: false } });
    expect(await credits.balance(UID)).toBe(9400);
  });

  it('stops when the payment behind it is refunded, and cannot be started again', async () => {
    await start('branch');
    await credits.syncPayment(pack(UID, { refundedCents: 9999 }), 'webhook');
    await server.runs.stopRunsOf(db, UID);
    expect((await work(1, 'finished')).stop).toBe(true);
    // Free credits were never touched, because the allowance was used up all along.
    expect(await credits.funds(UID)).toMatchObject({ balance: 1000, paid: 0 });
    expect(await start('quick')).toMatchObject({ status: 429 });
    spent = 0;
    expect(await start('quick')).toMatchObject({ status: 200, body: { balance: 850 } });
    await server.runs.forgetRuns(db, credits, TREE);
    expect(await credits.balance(UID)).toBe(1000);
  });
});
