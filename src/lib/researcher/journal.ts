import { foldJournal, type ResearchState, type RunState } from '@/lib/research/journal';
import type { AiEntry, Finding, Grade, Placement, RunView } from './types';

export interface SavedFinding { finding: Finding; personId: string; at: number }
export interface Lead { finding: Finding; placement: Placement; runId: string; at: number }
export interface PersonNote { personId: string; name: string; text: string; stalled: boolean; at: number }

/** Everything the AI researcher has done on a tree, as shown in the panel. */
export interface ResearcherState {
  state: ResearchState;
  /** The newest run's journal, unless it was undone. */
  run: RunState | null;
  view: RunView | null;
  findings: SavedFinding[];
  /** Every open lead from runs that were not undone, the most likely first. */
  leads: Lead[];
  notes: PersonNote[];
}

const RANK: Record<Grade, number> = { confirmed: 0, probable: 1, possible: 2 };

export function foldResearcher(entries: AiEntry[], views: RunView[]): ResearcherState {
  const state = foldJournal(entries);
  const undone = new Set(state.runs.filter((r) => r.undone).map((r) => r.runId));
  const latest = [...views].sort((a, b) => b.startedAt - a.startedAt)[0] ?? null;
  const view = latest && !undone.has(latest.runId) ? latest : null;
  const settled = new Set(entries.flatMap((e) => (undone.has(e.runId) ? [] : (e.resolved ?? []).map((r) => r.id))));
  const findings: SavedFinding[] = [];
  const leads = new Map<string, Lead>();
  const notes: PersonNote[] = [];
  for (const e of [...entries].sort((a, b) => b.seq - a.seq)) {
    if (undone.has(e.runId)) continue;
    if (e.lead && !settled.has(e.lead.id) && !state.rejected.has(e.lead.id) && !leads.has(e.lead.id)) leads.set(e.lead.id, { finding: e.lead, placement: e.placement ?? {}, runId: e.runId, at: e.seq });
    if (view && e.runId === view.runId) {
      const personId = e.placement?.existingId ?? e.placement?.newId;
      if (e.finding && personId) findings.push({ finding: e.finding, personId, at: e.seq });
      if (e.note) notes.push({ ...e.note, at: e.seq });
    }
  }
  return {
    state, view, findings, notes,
    run: view ? state.runs.find((r) => r.runId === view.runId) ?? null : null,
    leads: [...leads.values()].sort((a, b) => RANK[a.finding.grade] - RANK[b.finding.grade] || a.finding.gen - b.finding.gen),
  };
}

export const isActive = (view: Pick<RunView, 'status'> | null | undefined) => view?.status === 'running' || view?.status === 'stopping';
