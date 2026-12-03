import type { LanguageModel } from 'ai';
import type { AiContext } from './context';
import type { AssistantMode } from './prompts';

/**
 * A canned, deterministic "model" for local development (AI_FAKE_MODEL=1,
 * never in production). It answers from the context's first facts so the
 * whole flow — auth, budget, grounding checks, citations, UI — can be tried
 * against the emulators without an API key or any spend.
 */
export async function fakeModel(mode: AssistantMode, context: AiContext): Promise<LanguageModel> {
  const { MockLanguageModelV4 } = await import('ai/test');
  const facts = context.facts.slice(0, 4);
  const cite = (i: number) => (facts[i] ? ` [${facts[i].id}]` : '');
  const name = context.focus.name;
  const line = (i: number) => (facts[i] ? `${facts[i].label}${facts[i].date ? ` (${facts[i].date})` : ''}${facts[i].place ? ` in ${facts[i].place}` : ''}` : '');
  const outputs: Record<AssistantMode, unknown> = {
    ask: {
      answer: `(Local test model) From the tree: ${name} — ${line(0)}${cite(0)}. ${line(1)}${cite(1)}.`,
      confidence: 'medium',
      citations: facts.slice(0, 2).map((f) => f.id),
      uncertainties: ['This is a canned answer from the local test model, not a real AI response.'],
      answeredFromTree: true,
    },
    research: {
      summary: `(Local test model) ${name} has ${context.facts.length} recorded facts${cite(0)}.`,
      steps: [
        { title: 'Confirm the birth record', why: `The birth fact${cite(0)} needs an original record.`, recordTypes: ['Civil birth register', 'Church baptism register'], where: 'National or county archives; FamilySearch historical records', priority: 'high', citations: facts.slice(0, 1).map((f) => f.id) },
        { title: 'Search census returns', why: `Census entries can confirm household and residence${cite(1)}.`, recordTypes: ['National census'], where: 'FamilySearch; national archives', priority: 'medium', citations: facts.slice(1, 2).map((f) => f.id) },
      ],
      uncertainties: ['Canned output from the local test model.'],
    },
    story: {
      title: `(Local test model) The life of ${name}`,
      paragraphs: [{ text: `${name}: ${line(0)}${cite(0)}. ${line(1)}${cite(1)}.`, citations: facts.slice(0, 2).map((f) => f.id) }],
      uncertainties: ['Canned output from the local test model.'],
    },
  };
  const text = JSON.stringify(outputs[mode]);
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: 'text', text }],
      finishReason: { unified: 'stop', raw: undefined },
      usage: {
        inputTokens: { total: Math.ceil(context.text.length / 3.5), noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: Math.ceil(text.length / 3.5), text: undefined, reasoning: undefined },
      },
      warnings: [],
    }),
  });
}
