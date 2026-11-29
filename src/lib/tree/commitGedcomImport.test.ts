import { describe, expect, it, vi } from 'vitest';

const commits: { path: string }[][] = [];
let nextId = 0;

vi.mock('firebase/firestore', () => {
  const ref = (path: string) => ({ path, id: path.split('/').pop() });
  return {
    collection: (...parts: unknown[]) => ({ path: parts.filter((p) => typeof p === 'string').join('/') }),
    doc: (parent: { path: string }, ...rest: string[]) =>
      ref([parent.path, ...(rest.length ? rest : [`auto${nextId++}`])].join('/')),
    serverTimestamp: () => 'ts',
    Timestamp: { fromDate: (d: Date) => d },
    writeBatch: () => {
      const ops: { path: string }[] = [];
      return {
        set: (r: { path: string }) => ops.push({ path: r.path }),
        commit: async () => {
          commits.push(ops);
        },
      };
    },
  };
});
vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('@/lib/firebase/activity', () => ({ logTreeActivity: vi.fn(async () => undefined) }));

import { commitGedcomImport } from './commitGedcomImport';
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

    const all = commits.flat();
    expect(all).toHaveLength(estimateImportWrites(plan).writes);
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
