import { beforeEach, describe, expect, it, vi } from 'vitest';

const log: string[] = [];
const treeUpdates: Record<string, unknown>[] = [];
let tree: { userId: string; rootPersonId: string | null } | null;
let failTreeUpdate = false;

vi.mock('firebase/firestore', () => {
  const path = (parts: unknown[]) =>
    parts
      .map((p) => (typeof p === 'string' ? p : (p as { path?: string })?.path))
      .filter(Boolean)
      .join('/');
  return {
    doc: (...parts: unknown[]) => ({ path: path(parts) }),
    collection: (...parts: unknown[]) => ({ path: path(parts) }),
    getDoc: async () => ({
      exists: () => tree !== null,
      id: 'T1',
      data: () => tree,
    }),
    getDocs: async () => ({ empty: true, docs: [] }),
    writeBatch: () => {
      const ops: string[] = [];
      return {
        delete: (ref: { path: string }) => ops.push(ref.path),
        commit: async () => {
          log.push(...ops.map((p) => `delete ${p}`));
        },
      };
    },
    deleteDoc: async (ref: { path: string }) => {
      log.push(`delete ${ref.path}`);
    },
    updateDoc: async (ref: { path: string }, data: Record<string, unknown>) => {
      if (failTreeUpdate) throw new Error('permission-denied');
      log.push(`update ${ref.path}`);
      treeUpdates.push(data);
    },
    serverTimestamp: () => 'ts',
  };
});
vi.mock('./config', () => ({ db: {} }));
vi.mock('./storage', () => ({
  deletePersonFiles: vi.fn(async (userId: string, treeId: string, personId: string) => {
    log.push(`files users/${userId}/trees/${treeId}/persons/${personId}`);
  }),
}));
vi.mock('./relationships', () => ({
  removePersonRelationships: vi.fn(async (treeId: string, personId: string) => {
    log.push(`relationships ${treeId} ${personId}`);
  }),
  deleteAllTreeRelationships: vi.fn(),
}));
vi.mock('./members', () => ({ deleteAllTreeMembers: vi.fn(), deleteAllTreeInvites: vi.fn() }));
vi.mock('./activity', () => ({ deleteAllTreeActivity: vi.fn() }));
vi.mock('./genealogy', () => ({ deleteAllTreeSources: vi.fn(), GENEALOGY_DOC_ID: 'genealogy' }));

import { deletePerson } from './firestore';

describe('deletePerson', () => {
  beforeEach(() => {
    log.length = 0;
    treeUpdates.length = 0;
    tree = { userId: 'owner', rootPersonId: 'P9' };
    failTreeUpdate = false;
  });

  it('removes relationships first, then restricted docs, media under the owner, and the person', async () => {
    await deletePerson('T1', 'P1');

    expect(log[0]).toBe('relationships T1 P1');
    expect(log).toContain('delete trees/T1/persons/P1/restricted/profile');
    expect(log).toContain('delete trees/T1/persons/P1/restricted/genealogy');
    // Files live under the tree owner's uid even when an editor deletes.
    expect(log).toContain('files users/owner/trees/T1/persons/P1');
    expect(log.at(-1)).toBe('delete trees/T1/persons/P1');
    expect(treeUpdates).toHaveLength(0);
  });

  it('clears the tree home person when that person is deleted', async () => {
    tree = { userId: 'owner', rootPersonId: 'P1' };
    await deletePerson('T1', 'P1');

    expect(log.at(-1)).toBe('update trees/T1');
    expect(treeUpdates[0]).toMatchObject({ rootPersonId: null });
  });

  it('still succeeds when clearing the home person is refused', async () => {
    tree = { userId: 'owner', rootPersonId: 'P1' };
    failTreeUpdate = true;
    await expect(deletePerson('T1', 'P1')).resolves.toBeUndefined();
    expect(log).toContain('delete trees/T1/persons/P1');
  });

  it('refuses when the tree does not exist and deletes nothing', async () => {
    tree = null;
    await expect(deletePerson('T1', 'P1')).rejects.toThrow('Tree not found');
    expect(log).toHaveLength(0);
  });
});
