import { createPerson, createTree, deleteTree, updateTree } from '@/lib/firebase/firestore';
import { addRelationship } from '@/lib/firebase/relationships';
import type { SketchPlan, Slot } from './familySketch';

/** Save a new tree from a sketch. If any part fails, the half-made tree is removed. */
export async function createFamily(userId: string, plan: SketchPlan): Promise<string> {
  const treeId = await createTree(userId, { name: plan.treeName, description: '' });
  try {
    const saved = await Promise.all(plan.people.map(async ({ slot, data }) => [slot, await createPerson(treeId, data)] as const));
    const ids = new Map<Slot, string>(saved);
    await Promise.all([
      updateTree(treeId, { rootPersonId: ids.get('self')! }),
      ...plan.links.map((link) => addRelationship(treeId, link.type, ids.get(link.from)!, ids.get(link.to)!)),
    ]);
    return treeId;
  } catch (error) {
    await deleteTree(treeId, userId).catch(() => undefined);
    throw error;
  }
}
