/**
 * Firestore security rules may read at most 20 documents per batched write
 * (and 10 per individual write). Our rules read the tree document for every
 * write (plus the member document for editors), so a batch must stay at or
 * below 10 writes or production rejects it with "permission denied". The
 * emulator does not enforce this limit.
 */
export const RULES_SAFE_BATCH = 10;

/** Concurrent batch commits; keeps large imports fast despite small batches. */
export const BATCH_CONCURRENCY = 8;

/**
 * Pack groups of writes into batches of at most `maxOps`, never splitting a
 * group (e.g. a person's public doc, profile, and genealogy stay together).
 */
export function packIntoBatches<T>(groups: T[][], maxOps: number = RULES_SAFE_BATCH): T[][] {
  const batches: T[][] = [];
  let current: T[] = [];
  for (const group of groups) {
    if (group.length === 0) continue;
    if (group.length > maxOps) throw new Error(`A write group of ${group.length} exceeds the batch limit of ${maxOps}`);
    if (current.length + group.length > maxOps) {
      batches.push(current);
      current = [];
    }
    current.push(...group);
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

/**
 * Run `task` over `items` with bounded concurrency, in order of start. After
 * the first failure no new items start; in-flight ones finish, then the first
 * error is thrown.
 */
export async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  task: (item: T, index: number) => Promise<void>
): Promise<void> {
  let next = 0;
  let failure: { error: unknown } | null = null;
  const worker = async () => {
    while (!failure && next < items.length) {
      const index = next++;
      try {
        await task(items[index], index);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  if (failure) throw (failure as { error: unknown }).error;
}
