import { describe, expect, it, vi } from 'vitest';

const commits: { path: string }[][] = [];
const singles: string[] = [];
const deleted: string[] = [];
let nextId = 0;
/** Simulated security rules: return true to deny a write. */
let deny: (path: string, data: Record<string, unknown>) => boolean = () => false;
const denied = () => Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });

vi.mock('firebase/firestore', () => {
  const ref = (path: string) => ({ path, id: path.split('/').pop() });
  return {
    collection: (...parts: unknown[]) => ({ path: parts.filter((p) => typeof p === 'string').join('/') }),
    doc: (parent: { path: string }, ...rest: string[]) =>
      ref([parent.path, ...(rest.length ? rest : [`auto${nextId++}`])].join('/')),
    serverTimestamp: () => 'ts',
    Timestamp: { fromDate: (d: Date) => d },
    setDoc: async (r: { path: string }, data: Record<string, unknown>) => {
      if (deny(r.path, data)) throw denied();
      singles.push(r.path);
    },
    deleteDoc: async (r: { path: string }) => {
      deleted.push(r.path);
    },
    writeBatch: () => {
      const ops: { path: string; data: Record<string, unknown> }[] = [];
      return {
        set: (r: { path: string }, data: Record<string, unknown>) => ops.push({ path: r.path, data }),
        commit: async () => {
          if (ops.some((op) => deny(op.path, op.data))) throw denied();
          commits.push(ops);
        },
      };
    },
  };
});
vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('@/lib/firebase/activity', () => ({ logTreeActivity: vi.fn(async () => undefined) }));

import { commitGedcomImport, describeDeniedWrite } from './commitGedcomImport';
import { generateSyntheticGedcom } from '@/lib/gedcom/synthetic';
import { parseGedcomDocument } from '@/lib/gedcom/parser';
import { buildImportPlan } from '@/lib/gedcom/importPlan';
import { estimateImportWrites } from '@/lib/gedcom/importSize';
import { RULES_SAFE_BATCH } from '@/lib/firebase/batching';

describe('commitGedcomImport batching', () => {
  it('never commits more writes per batch than security rules allow, and keeps each person together', async () => {
    const plan = buildImportPlan(
      parseGedcomDocument(generateSyntheticGedcom({ people: 3050, seed: 42, currentYear: 2026 }).text),
      new Date(2026, 10, 29)
    );
    const progress: number[] = [];
    await commitGedcomImport({
      treeId: 'T1',
      plan,
      user: { uid: 'owner', displayName: 'Owner' },
      onProgress: (p) => progress.push(p.written),
    });

    const all = [...singles, ...commits.flat()];
    expect(all).toHaveLength(estimateImportWrites(plan).writes);
    expect(singles).toHaveLength(4);
    // Rules read the tree (and, for editors, the member doc) per write; Firestore allows 20 reads per batch.
    expect(RULES_SAFE_BATCH * 2).toBeLessThanOrEqual(20);
    expect(Math.max(...commits.map((c) => c.length))).toBeLessThanOrEqual(RULES_SAFE_BATCH);

    for (const batch of commits) {
      const personIds = new Set(
        batch.map((op) => /persons\/([^/]+)/.exec(op.path)?.[1]).filter((id): id is string => !!id)
      );
      for (const id of personIds) {
        const docs = batch.filter((op) => op.path.includes(`persons/${id}`)).map((op) => op.path);
        expect(docs.sort()).toEqual([
          `trees/T1/persons/${id}`,
          `trees/T1/persons/${id}/restricted/genealogy`,
          `trees/T1/persons/${id}/restricted/profile`,
        ]);
      }
    }
    expect(progress[progress.length - 1]).toBe(all.length);
  });
});

const smallPlan = () =>
  buildImportPlan(
    parseGedcomDocument(generateSyntheticGedcom({ people: 60, seed: 3, currentYear: 2026 }).text),
    new Date(2026, 10, 29)
  );

describe('commitGedcomImport permission errors', () => {
  it('names the denied collection and explains outdated rules, leaving the tree empty', async () => {
    commits.length = 0;
    singles.length = 0;
    deleted.length = 0;
    // The rules that were live in production: no sources, genealogy, or new profile fields.
    deny = (path, data) =>
      path.includes('/sources/') || path.endsWith('/restricted/genealogy') ||
      (path.endsWith('/restricted/profile') && 'treeId' in data);
    const err = await commitGedcomImport({ treeId: 'T1', plan: smallPlan(), user: null }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/private profile at trees\/T1\/persons\/[^/]+\/restricted\/profile \(permission-denied\)/);
    expect((err as Error).message).toMatch(/security rules deployed to this Firebase project are older/);
    expect(commits).toHaveLength(0);
    expect(deleted).toEqual(singles);
  });

  it('reports a source when only sources are denied', async () => {
    singles.length = 0;
    deleted.length = 0;
    deny = (path) => path.includes('/sources/');
    const err = await commitGedcomImport({ treeId: 'T1', plan: smallPlan(), user: null }).catch((e: Error) => e);
    expect((err as Error).message).toMatch(/creating a source at trees\/T1\/sources\//);
  });

  it('pinpoints the document when a later batch is denied', async () => {
    commits.length = 0;
    singles.length = 0;
    deny = (path) => path.includes('/relationships/');
    const err = await commitGedcomImport({ treeId: 'T1', plan: smallPlan(), user: null }).catch((e: Error) => e);
    expect((err as Error).message).toMatch(/^Import stopped after \d+ of \d+ writes/);
    expect((err as Error).message).toMatch(/creating a relationship at trees\/T1\/relationships\//);
  });

  it('blames edit access when even the person document is denied', () => {
    expect(describeDeniedWrite('person', 'trees/T/persons/p', 'permission-denied', false)).toMatch(/edit access/);
  });
});
