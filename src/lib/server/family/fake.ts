import { deflateSync, crc32 } from 'node:zlib';
import { MockLanguageModelV4 } from 'ai/test';
import type { AiContext } from '@/lib/ai/context';
import type { RawStorybook } from '@/lib/book/storybook';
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

/** A test storybook that says it is one, with a true part taken from the tree and one made-up name. */
export async function fakeStorybook(context: AiContext): Promise<RawStorybook> {
  await wait();
  const name = context.focus.name.split(' ')[0];
  const fact = context.facts.find((f) => f.personLabels[0] === context.focus.label && (f.date || f.place));
  const line = (text: string) => ({ text, picture: `Test scene for ${name}` });
  return {
    title: `${name} and the lost button`, look: 'A test look.',
    pages: [`This is a test story. One morning ${name} could not find a button.`, `${name} looked under the bed and behind the stove.`, 'The cat Pepperpot watched and said nothing.', `${name} asked the wind. The wind did not know.`, 'Then something small went clink in the porridge.', `“There you are,” said ${name}.`].map(line),
    true_parts: [...(fact ? [{ text: `${fact.label}: ${[fact.date, fact.place].filter(Boolean).join(', ')}`, facts: [fact.id] }] : []), { text: `${name} sailed to Atlantis in 1492`, facts: ['F999'] }],
  };
}

/** A plain picture whose colours depend on the scene, so that pages differ. */
export async function fakeDraw(scene: string): Promise<UploadedFile> {
  await wait();
  const [w, h] = [320, 240];
  const hue = [...`${scene}${Math.random()}`].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 90, 7);
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sun = (x - 230) ** 2 + (y - 70) ** 2 < 900;
    const hill = y > 165 + 18 * Math.sin(x / 45 + hue);
    rows.set(sun ? [250, 214, 120] : hill ? [96 + hue, 140, 104] : [214 - hue / 3, 226, 232], y * (w * 3 + 1) + 1 + x * 3);
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.from([0, 0, w >> 8, w & 255, 0, 0, h >> 8, h & 255, 8, 2, 0, 0, 0]);
  return { mediaType: 'image/png', bytes: new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])) };
}

/** Two seconds of quiet. */
export async function fakeSpeak(): Promise<UploadedFile> {
  await wait();
  const samples = 16_000;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + samples * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16_000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(samples * 2, 40);
  return { mediaType: 'audio/wav', bytes: new Uint8Array(wav) };
}
