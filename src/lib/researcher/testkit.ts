import { MockLanguageModelV4 } from 'ai/test';
import type { Person, Relationship } from '@/lib/types';
import { EMPTY_GENEALOGY } from '@/lib/types/genealogy';
import { fakeIO, fakeStore, type FakeStore } from '@/lib/research/testkit';
import type { ResearchTools } from './agent';
import type { RunStore, SliceDeps } from './run';
import type { AiEntry, ReadSource, ResearchTask, RunRecord } from './types';

/** In-memory run store and scripted models. All people and sources here are invented. */

type Call = { tool: string; input: unknown };
const usage = (input = 5000, output = 300) => ({ inputTokens: { total: input, noCache: undefined, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: output, text: undefined, reasoning: undefined } });

/** A researcher that follows a script: one list of tool calls per step. */
export function scripted(script: (step: number, prompt: string) => Call[], onPrompt?: (prompt: string) => void) {
  return new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      const text = JSON.stringify(prompt);
      onPrompt?.(text);
      const step = prompt.filter((m) => m.role === 'assistant').length;
      return {
        content: script(step, text).map((c, i) => ({ type: 'tool-call' as const, toolCallId: `${step}-${i}`, toolName: c.tool, input: JSON.stringify(c.input) })),
        finishReason: { unified: 'tool-calls' as const, raw: undefined }, usage: usage(), warnings: [],
      };
    },
  });
}

export const finish = (summary = 'Done.', try_next?: string): Call => ({ tool: 'finish', input: { summary, ...(try_next ? { try_next } : {}) } });

export type Verdict = 'supported' | 'likely' | 'doubtful' | 'contradicted';
export function reviewer(verdict: Verdict | ((prompt: string) => Verdict), extra: Record<string, unknown> = {}) {
  return new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      const v = typeof verdict === 'string' ? verdict : verdict(JSON.stringify(prompt));
      return {
        content: [{ type: 'text' as const, text: JSON.stringify({ counterargument: '', verdict: v, unsupported_facts: [], conflicts: [], other_differences: [], explanation: `Reviewed: ${v}.`, would_settle: v === 'supported' ? '' : 'A baptism record.', ...extra }) }],
        finishReason: { unified: 'stop' as const, raw: undefined }, usage: usage(2000, 200), warnings: [],
      };
    },
  });
}

/** Web pages by address; a search returns every page that mentions the first query. */
export function library(pages: Record<string, string>): ResearchTools & { opened: string[] } {
  const opened: string[] = [];
  return {
    opened,
    async searchWeb({ queries }) {
      return Object.entries(pages).filter(([, text]) => text.includes(queries[0])).map(([url, text]) => ({ url, title: `Page at ${url}`, text: text.slice(0, 40) }));
    },
    async searchArchive() { return []; },
    async openPage(url) {
      opened.push(url);
      return { url, title: `Page at ${url}`, text: pages[url] ?? '', links: [], images: [] };
    },
    async readScan() { throw new Error('not used'); },
  };
}

export const task = (id: string, name: string, more: Partial<ResearchTask> = {}): ResearchTask => ({ id, personId: id, name, gen: 0, rank: 0, state: 'todo', attempt: 0, tried: [], ...more });

export function runRecord(tasks: ResearchTask[], more: Partial<RunRecord> = {}): RunRecord {
  return {
    runId: 'run-1', treeId: 't1', userId: 'u1', startPersonId: tasks[0]?.personId ?? '', status: 'running', budgetUsd: 5, spentUsd: 0, creditsLimit: 1000, creditsUsed: 0, creditsPerUsd: 200,
    tasks, counts: { tasksDone: 0, tasksLeft: tasks.length, searches: 0, pages: 0, documents: 0, rejected: 0 }, peopleAdded: 0, startedAt: 1, beatAt: 1, lastSeq: 1, leaseId: null, leaseUntil: 0, ...more,
  };
}

export interface MemoryRun { store: RunStore; tree: FakeStore; run: RunRecord; entries: AiEntry[]; finished: RunRecord[]; stop: boolean; pause: boolean; held: boolean; canEdit: boolean }

export function memoryRun(run: RunRecord, persons: Person[], relationships: Relationship[] = [], history: Partial<Awaited<ReturnType<RunStore['loadHistory']>>> = {}): MemoryRun {
  const tree = fakeStore(persons, relationships);
  const io = fakeIO(tree, {});
  const memory: MemoryRun = { tree, run, entries: [], finished: [], stop: false, pause: false, held: true, canEdit: true, store: undefined as unknown as RunStore };
  memory.store = {
    async claim(leaseId) {
      if (memory.run.status === 'finished' || memory.run.status === 'paused') return null;
      return Object.assign(memory.run, { leaseId });
    },
    async save() { return { held: memory.held, stop: memory.stop, pause: memory.pause }; },
    async loadTree() { return { persons: [...tree.persons], relationships: [...tree.relationships] }; },
    async loadHistory() { return { added: new Set(), dismissed: new Set(), leads: new Set(), ...history }; },
    async genealogy(ids) { return new Map(ids.map((id) => [id, tree.genealogy.get(id) ?? EMPTY_GENEALOGY])); },
    async refresh() { return { persons: [...tree.persons], relationships: [...tree.relationships] }; },
    async canEdit() { return memory.canEdit; },
    async commit(step, _sources, entry) {
      const before = new Set(tree.persons.map((p) => p.id));
      const rels = new Set(tree.relationships.map((r) => r.id));
      if (!(await io.commit({ ...step, entry }))) return null;
      memory.entries.push(entry);
      return { entry, created: tree.persons.filter((p) => !before.has(p.id)), relationships: tree.relationships.filter((r) => !rels.has(r.id)) };
    },
    async journal(entry) { memory.entries.push(entry); },
    async finish(done) { memory.finished.push(structuredClone(done)); },
  };
  return memory;
}

export function memoryUsage(limitUsd = 20) {
  let spent = 0;
  const open = new Map<string, number>();
  const settled: { id: string; usd: number; paidUsd?: number }[] = [];
  const usageStore: SliceDeps['usage'] = {
    async reserve({ requestId, maxCostUsd, paid }) {
      if (paid) return { ok: true } as never;
      const held = [...open.values()].reduce((a, b) => a + b, 0);
      if (spent + held + maxCostUsd > limitUsd) return { ok: false, code: 'budget_exhausted', message: 'Used up' };
      open.set(requestId, maxCostUsd);
      return { ok: true } as never;
    },
    async settle({ requestId, costUsd, paidUsd }) {
      open.delete(requestId);
      spent += costUsd;
      settled.push({ id: requestId, usd: costUsd, ...(paidUsd ? { paidUsd } : {}) });
      return { monthSpentUsd: spent };
    },
    async monthSpent() { return spent; },
  };
  return Object.assign(usageStore, { settled, open });
}

export const readSource = (id: string, url: string, text: string, kind: ReadSource['kind'] = 'page'): ReadSource => ({ id, url, title: `Page ${id}`, site: new URL(url).hostname.split('.').slice(-2).join('.'), kind, text });
