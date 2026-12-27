import { MockLanguageModelV4 } from 'ai/test';
import type { Look, RawPeople } from '@/lib/intake/material';
import type { UploadedFile } from './models';

/**
 * Stand-ins for the family tools (AI_FAKE_MODEL=1, never in production). They
 * understand a handful of plain sentences and one made-up test letter, so the
 * whole flow can be tried on the emulators without an API key.
 */
export const TEST_LETTER = 'Test letter. My father Silas Harrow was born in 1861 in Dunmore. My mother Lydia Harrow died in 1931. Your loving sister, Ruth Harrow, 1933.';

const usage = (input: number, output: number) => ({ inputTokens: { total: input, noCache: undefined, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: output, text: undefined, reasoning: undefined } });
const reply = (value: unknown, input: number, output: number) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }], finishReason: { unified: 'stop' as const, raw: undefined }, usage: usage(input, output), warnings: [] });
const wait = () => new Promise((resolve) => setTimeout(resolve, Number(process.env.AI_FAKE_PACE_MS ?? 700)));

const NAME = '([A-Z][a-z]+) ([A-Z][a-z]+)';

export function readPlainSentences(text: string): RawPeople {
  const people: RawPeople['people'] = [];
  const links: RawPeople['links'] = [];
  const person = (given: string, surname: string, quote: string, sex: 'male' | 'female' | 'unknown' = 'unknown') => {
    let p = people.find((x) => x.given === given && x.surname === surname);
    if (!p) people.push((p = { ref: `P${people.length + 1}`, given, surname, married_name: '', sex, is_teller: false, living: 'unknown', quote, facts: [] }));
    if (sex !== 'unknown') p.sex = sex;
    return p;
  };
  const link = (relation: 'parent' | 'spouse' | 'sibling', a: string, b: string, quote: string) => links.push({ relation, a, b, quote, sure: true, marriage_date: '', marriage_place: '' });
  const signed = new RegExp(`(?:sister|brother|son|daughter), ${NAME}`).exec(text) ?? new RegExp(`I am ${NAME}`).exec(text);
  let teller: RawPeople['people'][number] | null = null;
  const me = () => {
    if (!teller) {
      teller = signed ? person(signed[1], signed[2], signed[0]) : { ref: `P${people.length + 1}`, given: '', surname: '', married_name: '', sex: 'unknown' as const, is_teller: true, living: 'yes' as const, quote: '', facts: [] };
      teller.is_teller = true;
      if (!signed) people.push(teller);
    }
    return teller;
  };
  for (const m of text.matchAll(new RegExp(`[Mm]y (father|mother) ${NAME}`, 'g'))) link('parent', person(m[2], m[3], m[0], m[1] === 'father' ? 'male' : 'female').ref, me().ref, m[0]);
  for (const m of text.matchAll(new RegExp(`${NAME} married ${NAME}`, 'g'))) link('spouse', person(m[1], m[2], m[0]).ref, person(m[3], m[4], m[0]).ref, m[0]);
  for (const m of text.matchAll(new RegExp(`${NAME} was the (father|mother) of ${NAME}`, 'g'))) link('parent', person(m[1], m[2], m[0], m[3] === 'father' ? 'male' : 'female').ref, person(m[4], m[5], m[0]).ref, m[0]);
  for (const m of text.matchAll(new RegExp(`${NAME} (was born|died) in (\\d{4})(?: in ([A-Z][a-z]+))?`, 'g'))) person(m[1], m[2], m[0]).facts.push({ tag: m[3] === 'died' ? 'DEAT' : 'BIRT', value: '', date: m[4], place: m[5] ?? '', quote: m[0] });
  return { people, links, unclear: people.length ? [] : ['Who is this about?'] };
}

export const fakeModels = () => ({
  look: { id: 'test/look', model: new MockLanguageModelV4({ doGenerate: async ({ prompt }) => {
    await wait();
    const file = prompt.flatMap((m) => (m.role === 'user' ? m.content : [])).find((c) => c.type === 'file');
    const small = file?.type === 'file' && JSON.stringify(file.data).length < 8000;
    const look: Look = small
      ? { kind: 'photo', title: 'Test photograph', date: '', about: 'Test reading of a small picture.', language: '', transcription: '', translation: '' }
      : { kind: 'letter', title: 'Test letter from Ruth', date: '1933', about: 'Test reading: a made-up letter used for trying OpenTree.', language: 'English', transcription: TEST_LETTER, translation: '' };
    return reply(look, 1500, 400);
  } }) },
  people: { id: 'test/people', model: new MockLanguageModelV4({ doGenerate: async ({ prompt }) => {
    await wait();
    const text = prompt.flatMap((m) => (m.role === 'user' ? m.content : [])).map((c) => (c.type === 'text' ? c.text : '')).join(' ');
    return reply(readPlainSentences(text), 2000, 700);
  } }) },
});

export const fakeHear = async () => { await wait(); return { text: 'Test recording. My father Silas Harrow was born in 1861 in Dunmore.', language: 'English' }; };
/** Nothing is restored: the same picture comes back, so the before and after can be tried. */
export const fakeRestore = async (file: UploadedFile) => { await wait(); return file; };
