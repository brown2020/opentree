import { describe, expect, it } from 'vitest';
import { childOf, person, spouseOf } from '@/lib/research/testkit';
import { buildFamilyIndex } from '@/lib/tree/familyIndex';
import { buildAiContext } from '@/lib/ai/context';
import { BIO_CREDIT, storyAsBiography } from './biography';
import { bookEntries, bookIndex, bookParts, buildChapter, sentences, spokenChapter } from './book';
import { interviewText, questionsAsText, questionsFor } from './questions';
import { checkStorybook } from './storybook';

const people = [
  person('ann', 'Ann', 'Harrow', { gender: 'female', isLiving: true, birthDateText: '1950' }),
  person('silas', 'Silas', 'Harrow', { gender: 'male', birthDateText: '1861', birthPlace: 'Dunmore', deathDateText: '1930', bio: 'He kept bees. Everyone liked him.\n\nHe built the mill in St. Mary.\n\nFrom Test Archive: https://example.org/silas' }),
  person('ruth', 'Ruth', 'Harrow', { gender: 'female', deathDateText: '1940' }),
  person('old', 'Amos', 'Harrow', { gender: 'male', birthDateText: 'ABT 1830', deathDateText: '1890' }),
];
const links = [childOf('silas', 'ann'), childOf('ruth', 'ann'), spouseOf('silas', 'ruth'), childOf('old', 'silas')];
const full = buildFamilyIndex(people, links);

describe('family book', () => {
  it('goes back by generation and leaves living people out unless asked', () => {
    const shown = bookIndex(people, links, false);
    expect(shown.byId.has('ann')).toBe(false);
    expect(bookParts(full, shown, 'ann', 4)).toEqual([{ title: 'Parents', personIds: ['silas', 'ruth'] }, { title: 'Grandparents', personIds: ['old'] }]);
    expect(bookParts(full, bookIndex(people, links, true), 'ann', 1).map((p) => p.personIds)).toEqual([['ann'], ['silas', 'ruth']]);
  });

  it('never names a living person in anyone’s chapter or entry', () => {
    const shown = bookIndex(people, links, false);
    const chapters = ['silas', 'ruth', 'old'].map((id) => buildChapter(shown.byId.get(id)!, null, shown));
    expect(JSON.stringify([chapters, bookEntries(shown)])).not.toContain('Ann');
  });

  it('writes short entries by surname', () => {
    const silas = bookEntries(full).find((e) => e.id === 'silas')!;
    expect(silas).toMatchObject({ sortName: 'Harrow, Silas', life: '1861 – 1930' });
    expect(silas.lines).toEqual(['Born in Dunmore.', 'Son of Amos Harrow.', 'Married Ruth Harrow.', 'Children: Ann.']);
  });

  it('reads a chapter sentence by sentence, without its credit line', () => {
    const spoken = spokenChapter(buildChapter(full.byId.get('silas')!, null, full));
    expect(spoken[0].text).toBe('Silas Harrow, 1861 to 1930.');
    expect(spoken[1]).toEqual({ id: 'silas-about-0-0', text: 'He kept bees.' });
    expect(spoken.map((s) => s.text).join(' ')).not.toContain('https');
    expect(new Set(spoken.map((s) => s.id)).size).toBe(spoken.length);
  });

  it('loses nothing when it splits sentences', () => {
    for (const text of ['One. Two! “Three?” said Ann. And 3.5 miles', 'No end', 'Wait... what?']) expect(sentences(text).join(' ')).toBe(text);
  });
});

describe('questions for a relative', () => {
  const texts = questionsFor(full, 'ann').map((q) => q.text);
  it('asks for what is missing, in that relative’s words', () => {
    expect(texts).toContain('Where was your mother Ruth born, and about when?');
    expect(texts).toContain('What were the names of your mother Ruth’s parents? Even a first name or a nickname helps.');
    expect(texts).toContain('What was the name of your father Silas’s mother?');
    expect(texts.some((t) => t.includes('Silas born'))).toBe(false);
    expect(questionsFor(full, 'ann')[0].gap).toBe(true);
  });
  it('makes a letter, and an interview the reader can use', () => {
    expect(questionsAsText({ firstName: 'Ann' }, ['A?', 'B?'])).toContain('1. A?\n2. B?');
    const text = interviewText({ firstName: 'Ann', lastName: 'Harrow' }, [{ question: 'A?', answer: ' yes ' }, { question: 'B?', answer: ' ' }]);
    expect(text).toContain('I am Ann Harrow');
    expect(text).toContain('Question: A?\nAnswer: yes');
    expect(text).not.toContain('B?');
  });
});

describe('storybook', () => {
  const context = buildAiContext({ focusId: 'silas', persons: people, genealogy: new Map(), relationships: links, sources: [] });
  const born = context.facts.find((f) => f.place === 'Dunmore')!.id;
  it('calls true only what the tree says, and names what was invented', () => {
    const page = { text: 'One day Silas met a goat called Bartholomew in Dunmore.', picture: 'A goat' };
    const story = checkStorybook({ title: 'T', look: 'L', pages: Array(6).fill(page), true_parts: [{ text: 'Silas was born in Dunmore in 1861.', facts: [born] }, { text: 'Silas was a sailor.', facts: ['F99'] }, { text: 'Silas moved to Wexford in 1870.', facts: [born] }] }, context);
    expect(story.truths).toEqual(['Silas was born in Dunmore in 1861.']);
    expect(story.invented).toEqual(['Bartholomew']);
  });
});

describe('a story kept as a biography', () => {
  it('drops the marks, says who wrote it, and stays within what a biography holds', () => {
    expect(storyAsBiography(['He was born in 1861 [F1, S2].'])).toEqual({ bio: `He was born in 1861.\n\n${BIO_CREDIT}`, shortened: false });
    const long = storyAsBiography(Array(5).fill('x'.repeat(700)));
    expect(long.shortened).toBe(true);
    expect(long.bio.length).toBeLessThanOrEqual(2000);
    expect(storyAsBiography(['x'.repeat(3000)]).bio).toBe('');
  });
});
