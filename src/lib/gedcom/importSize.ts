import { RULES_SAFE_BATCH } from '../firebase/batching';

import type { ImportPlan } from './importPlan';

/**
 * Writes per Firestore batch during import. Firestore allows 500 writes per
 * batch, but security rules may read only 20 documents per batch and ours
 * read the tree document for every write, so larger batches are rejected in
 * production as "permission denied" (see src/lib/firebase/batching.ts).
 */
export const IMPORT_BATCH_SIZE = RULES_SAFE_BATCH;

/** Each person is a public doc, a restricted profile, and a genealogy doc. */
export const WRITES_PER_PERSON = 3;

export function estimateImportWrites(plan: Pick<ImportPlan, 'persons' | 'relationships' | 'sources'>) {
  const writes =
    plan.persons.length * WRITES_PER_PERSON + plan.relationships.length + plan.sources.length;
  return { writes, batches: Math.ceil(writes / IMPORT_BATCH_SIZE) };
}
