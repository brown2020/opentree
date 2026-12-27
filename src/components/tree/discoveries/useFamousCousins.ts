import { useEffect, useMemo, useState } from 'react';
import { authFetch, readApi } from '@/lib/api/authFetch';
import type { FamousDescendant } from '@/lib/research/types';
import { closestCousins, founders, itemsOf, relateFamous, type DirectLine, type FamousCousin } from '@/lib/tree/discoveries';
import type { FamilyIndex } from '@/lib/tree/familyIndex';

/** Kept for the visit, so returning to the view does not ask again. */
const answers = new Map<string, FamousDescendant[]>();
const MAX_LOOKUPS = 30;
const AT_ONCE = 2;

interface Progress { key: string; done: number; failed: number }

/**
 * Looks for well-known descendants of the furthest identified ancestors. Only
 * public Wikidata identifiers of people who have died are sent.
 */
export function useFamousCousins(index: FamilyIndex, line: DirectLine, links: Map<string, Set<string>> | undefined) {
  const [progress, setProgress] = useState<Progress>({ key: '', done: 0, failed: 0 });
  const wanted = useMemo(
    () => founders(index, line, links).sort((a, b) => a.gen - b.gen).slice(0, MAX_LOOKUPS).map((f) => f.item),
    [index, line, links]
  );
  const key = wanted.join(',');

  useEffect(() => {
    const abort = new AbortController();
    const queue = key.split(',').filter((item) => item && !answers.has(item));
    let done = 0;
    let failed = 0;
    const worker = async () => {
      for (let item = queue.shift(); item && !abort.signal.aborted; item = queue.shift()) {
        try {
          const result = await readApi<{ people: FamousDescendant[] }>(
            await authFetch('/api/research/lookup', { method: 'POST', body: JSON.stringify({ op: 'descendants', id: item }), signal: abort.signal })
          );
          if (result.ok) answers.set(item, result.data.people);
          else failed++;
        } catch {
          failed++;
        }
        done++;
        if (!abort.signal.aborted) setProgress({ key, done, failed });
      }
    };
    void Promise.all(Array.from({ length: AT_ONCE }, worker));
    return () => abort.abort();
  }, [key]);

  const failed = progress.key === key ? progress.failed : 0;
  const answered = wanted.filter((item) => answers.has(item)).length;
  const cousins = useMemo((): FamousCousin[] => {
    if (answered === 0) return [];
    const treeIds = new Map([...line.keys()].flatMap((id) => itemsOf(id, links).map((item) => [item, id] as const)));
    return closestCousins(
      key.split(',').flatMap((item) => answers.get(item) ?? []).map((p) => relateFamous(p, line, (item) => treeIds.get(item))).filter((c): c is FamousCousin => c !== null)
    );
  }, [answered, key, line, links]);

  return { cousins, total: wanted.length, answered, failed, searching: answered + failed < wanted.length };
}
