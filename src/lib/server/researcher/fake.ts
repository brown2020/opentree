import { MockLanguageModelV4 } from 'ai/test';
import type { ResearchTools } from '@/lib/researcher/agent';

/**
 * A scripted stand-in for the researcher (AI_FAKE_MODEL=1, never in
 * production). It "reads" made-up pages labeled as test sources, so the whole
 * flow (worker, checks, saving, leads, undo) can be tried on the emulators
 * without an API key. Everything it adds says it came from a test source.
 */

const FATHERS = ['Josiah', 'Nathan', 'Silas', 'Asa', 'Caleb', 'Eben', 'Moses', 'Enoch'];
const MOTHERS = ['Martha', 'Lydia', 'Abigail', 'Hannah', 'Prudence', 'Mercy', 'Dorcas', 'Tamsin'];
const pick = (list: string[], name: string) => list[[...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % list.length];
const EARLIEST = 1760;

interface Script { name: string; surname: string; born: number | null; father: string; mother: string; url: string }

function scriptFor(name: string, born: number | null): Script {
  const surname = name.split(' ').at(-1) ?? 'Unknown';
  return { name, surname, born, father: pick(FATHERS, `${name}f`), mother: pick(MOTHERS, `${name}m`), url: `https://records.example/${encodeURIComponent(name.replace(/ /g, '-'))}-${born ?? 'undated'}` };
}
const known = (s: Script): s is Script & { born: number } => s.born !== null && s.born > EARLIEST;
const sentence = (s: Script & { born: number }) => `${s.name}, born ${s.born}, was the son or daughter of ${s.father} ${s.surname}, born ${s.born - 28}, a cooper, who died ${s.born + 40}.`;
const second = (s: Script & { born: number }) => `The household of ${s.name} also names ${s.mother}, born ${s.born - 25}, who died ${s.born + 45}.`;

const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
});
const usage = (input: number, output: number) => ({ inputTokens: { total: input, noCache: undefined, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: output, text: undefined, reasoning: undefined } });
const pace = () => Number(process.env.AI_FAKE_PACE_MS ?? 700);

export function fakeResearcher() {
  return new MockLanguageModelV4({
    doGenerate: async ({ prompt, abortSignal }) => {
      await wait(pace(), abortSignal);
      const text = JSON.stringify(prompt.filter((m) => m.role === 'user'));
      const s = scriptFor(/Research T1, ([^.]+)\./.exec(text)?.[1] ?? 'Unknown', Number(/T1 subject: [^\\]*?born [^\\;]*?(\d{4})/.exec(text)?.[1] ?? NaN) || null);
      const step = prompt.filter((m) => m.role === 'assistant').length;
      const call = (toolName: string, input: unknown, n = 0) => ({ type: 'tool-call' as const, toolCallId: `c${step}-${n}`, toolName, input: JSON.stringify(input) });
      const relative = (relation: 'father' | 'mother', given: string, surname: string, sex: string, quote: string, born: number, died: number) => ({
        about: 'T1', relation, person: { given, surname, sex },
        facts: [{ tag: 'BIRT', date: String(born), evidence: [0] }, { tag: 'DEAT', date: String(died), evidence: [0] }],
        evidence: [{ source: 'S1', quote }], reasoning: `Test source: it names ${given} together with ${s.name}.`,
      });
      const content = step === 0 ? [call('search_web', { objective: `Parents of ${s.name}|${s.born ?? ''}`, queries: [`${s.name} ${s.born ?? ''} parents`] })]
        : !known(s) ? [call('finish', { summary: `Test run: nothing more was found about ${s.name}.` })]
        : step === 1 ? [call('read_page', { url: s.url })]
        : step === 2 ? [
          call('propose', relative('father', s.father, s.surname, 'male', sentence(s), s.born - 28, s.born + 40)),
          call('propose', relative('mother', s.mother, '', 'female', second(s), s.born - 25, s.born + 45), 1),
        ]
        : [call('finish', { summary: `Test run: a test source names the father of ${s.name}. The mother is only named in the household, so she is a lead.` })];
      return { content, finishReason: { unified: 'tool-calls', raw: undefined }, usage: usage(6000, 400), warnings: [] };
    },
  });
}

export function fakeChecker() {
  return new MockLanguageModelV4({
    doGenerate: async ({ prompt, abortSignal }) => {
      await wait(pace() / 2, abortSignal);
      const mother = /was the mother of/.test(JSON.stringify(prompt));
      const text = JSON.stringify({
        counterargument: 'Test check.', verdict: mother ? 'likely' : 'supported', unsupported_facts: [], conflicts: [], other_differences: [],
        explanation: mother ? 'Test check: she is named in the household, but not as the mother.' : 'Test check: the passage names both people and how they were related.',
        would_settle: mother ? 'A birth or baptism record naming both parents.' : '',
      });
      return { content: [{ type: 'text', text }], finishReason: { unified: 'stop', raw: undefined }, usage: usage(2500, 200), warnings: [] };
    },
  });
}

export function fakeTools(): ResearchTools {
  const pages = new Map<string, string>();
  return {
    async searchWeb({ objective }, signal) {
      await wait(pace(), signal);
      const [who, born] = objective.replace(/^Parents of /, '').split('|');
      const s = scriptFor(who, Number(born) || null);
      if (!known(s)) return [];
      pages.set(s.url, `This is a made-up test page for trying OpenTree. ${sentence(s)} ${second(s)}`);
      return [{ url: s.url, title: `Test source about ${s.name}`, text: `Test source. A page about ${s.name}.` }];
    },
    async searchArchive() { return []; },
    async openPage(url, signal) {
      await wait(pace(), signal);
      return { url, title: `Test source: ${decodeURIComponent(url.split('/').at(-1) ?? '').replace(/-/g, ' ')}`, text: pages.get(url) ?? '', links: [], images: [] };
    },
    async readScan() { return { transcription: 'Test source.', about: 'Test source.' }; },
  };
}
