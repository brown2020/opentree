import { describe, expect, it } from 'vitest';
import { carryOver } from '@/lib/server/researcher/service';
import { foldResearcher } from './journal';
import { task } from './testkit';
import type { AiEntry, Finding, RunView } from './types';

const finding = (id: string, more: Partial<Finding> = {}): Finding => ({ id, subjectId: 'asa', subjectName: 'Asa Fennimore', gen: 0, evidence: [], facts: [], why: '', check: '', conflicts: [], grade: 'probable', ...more });
const entry = (seq: number, more: Partial<AiEntry>): AiEntry => ({ runId: 'r1', seq, userId: 'u', k: 'step', ...more } as AiEntry);
const view = (runId: string, startedAt: number) => ({ runId, startedAt, status: 'finished' }) as unknown as RunView;
const begun = entry(1, { k: 'start', startPersonId: 'asa' } as Partial<AiEntry>);

describe('what the panel shows', () => {
  it('keeps leads apart, the likelier first, until someone decides', () => {
    const entries = [begun, entry(2, { lead: finding('a', { grade: 'possible' }), placement: { newId: 'x' } }), entry(3, { lead: finding('b') }), entry(4, { lead: finding('c') }), entry(5, { resolved: [{ id: 'c', accepted: false }] })];
    const state = foldResearcher(entries, [view('r1', 1)]);
    expect(state.leads.map((l) => l.finding.id)).toEqual(['b', 'a']);
    expect(state.findings).toEqual([]);
  });

  it('forgets everything from a run that was undone', () => {
    const entries = [begun, entry(2, { lead: finding('a') }), entry(3, { finding: finding('b'), placement: { newId: 'x' } }), entry(4, { k: 'undone' } as Partial<AiEntry>)];
    const state = foldResearcher(entries, [view('r1', 1)]);
    expect(state).toMatchObject({ view: null, run: null, leads: [], findings: [] });
  });
});

describe('continuing an earlier run', () => {
  it('keeps what was tried, adds people who are new, and drops old holds', () => {
    const before = [task('done', 'A', { state: 'done' }), task('half', 'B', { state: 'doing', heldUsd: 0.2, heldAttempt: 1, tried: ['parish books'] })];
    const tasks = carryOver(before, [task('done', 'A'), task('half', 'B'), task('new', 'C')]);
    expect(tasks.map((t) => [t.personId, t.state])).toEqual([['done', 'done'], ['half', 'todo'], ['new', 'todo']]);
    expect(tasks[1].tried).toEqual(['parish books']);
    expect(tasks[1]).not.toHaveProperty('heldUsd');
  });
});
