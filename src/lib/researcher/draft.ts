import { DEPTH_IDS, type ResearchDepth } from './config';

/** What someone had chosen when they went to pay, for when the payment takes them away from the page. */
export interface ResearchDraft { depth: ResearchDepth['id']; question: string }

const KEY = 'opentree:research-draft';

export function saveDraft(treeId: string, draft: ResearchDraft): void {
  try { sessionStorage.setItem(KEY, JSON.stringify({ treeId, ...draft })); } catch { /* Private windows may refuse; they choose again, then. */ }
}

export function readDraft(treeId: string): ResearchDraft | null {
  try {
    const draft = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as (ResearchDraft & { treeId: string }) | null;
    if (draft?.treeId !== treeId || !DEPTH_IDS.includes(draft.depth)) return null;
    return { depth: draft.depth, question: String(draft.question ?? '').slice(0, 500) };
  } catch {
    return null;
  }
}

export function clearDraft(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* Nothing was kept, then. */ }
}
