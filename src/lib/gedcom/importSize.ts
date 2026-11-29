import type { ImportPlan } from './importPlan';

/** Writes per Firestore batch during import (hard limit is 500). */
export const IMPORT_BATCH_SIZE = 400;

/** Each person is a public doc, a restricted profile, and a genealogy doc. */
export const WRITES_PER_PERSON = 3;

export function estimateImportWrites(plan: Pick<ImportPlan, 'persons' | 'relationships' | 'sources'>) {
  const writes =
    plan.persons.length * WRITES_PER_PERSON + plan.relationships.length + plan.sources.length;
  return { writes, batches: Math.ceil(writes / IMPORT_BATCH_SIZE) };
}
