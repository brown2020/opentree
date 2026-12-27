import { describe, expect, it } from 'vitest';
import { buildFamilyIndex } from '@/lib/tree/familyIndex';
import { childOf as parent, person } from '@/lib/research/testkit';
import { splitText, type Look, type RawPeople } from './material';
import { planIntake, seemsLiving, suggestChoices } from './plan';
import { checkReading } from './reading';
import { folderFor } from './prepare';
import { readPlainSentences, TEST_LETTER } from '@/lib/server/family/fake';
import { realType } from '@/lib/server/family/service';
import { planFill, planUnfill, type ProfileValues } from '@/lib/research/fill';
import { EMPTY_GENEALOGY } from '@/lib/types/genealogy';

const NOW = new Date('2026-12-27');
const look = (transcription: string, extra: Partial<Look> = {}): Look => ({ kind: 'letter', title: 'A letter', date: '1933', about: '', language: 'English', transcription, translation: '', ...extra });
const raw = (people: Partial<RawPeople['people'][number]>[], links: Partial<RawPeople['links'][number]>[] = []): RawPeople => ({
  people: people.map((p, i) => ({ ref: `P${i + 1}`, given: '', surname: '', married_name: '', sex: 'unknown', is_teller: false, living: 'unknown', quote: '', facts: [], ...p })),
  links: links.map((l) => ({ relation: 'parent', a: 'P1', b: 'P2', quote: '', sure: true, marriage_date: '', marriage_place: '', ...l })), unclear: [],
});
const fact = (tag: 'BIRT' | 'DEAT' | 'OCCU', quote: string, extra: Partial<{ date: string; place: string; value: string }> = {}) => ({ tag, quote, date: '', place: '', value: '', ...extra });
const run = { runId: 'run', userId: 'u', seq: 1000 };

describe('checkReading', () => {
  it('drops people, facts, and links whose words are not in the text', () => {
    const r = checkReading(look('Anna Berg was born in 1890 in Bergen. Her son Olaf Berg.'), raw([
      { given: 'Anna', surname: 'Berg', quote: 'Anna Berg', facts: [fact('BIRT', 'Anna Berg was born in 1890 in Bergen', { date: '1890', place: 'Bergen' }), fact('OCCU', 'Anna was a midwife', { value: 'Midwife' })] },
      { given: 'Olaf', surname: 'Berg', quote: 'Her son Olaf Berg' },
      { given: 'Greta', surname: 'Berg', quote: 'Greta Berg' },
    ], [{ quote: 'Her son Olaf Berg' }, { a: 'P1', b: 'P3', quote: 'Greta, her daughter' }, { relation: 'spouse', quote: 'Anna wed Olaf' }]));
    expect(r.people.map((p) => p.given)).toEqual(['Anna', 'Olaf']);
    expect(r.people[0].facts).toMatchObject([{ tag: 'BIRT', date: '1890', place: 'Bergen' }]);
    expect(r.links).toHaveLength(1);
  });

  it('drops a year the quoted words do not give, and a surname the text never uses', () => {
    const r = checkReading(look('Anna was born in the old house.'), raw([{ given: 'Anna', surname: 'Lindqvist', quote: 'Anna was born', facts: [fact('BIRT', 'Anna was born in the old house', { date: '1890' })] }]));
    expect(r.people[0]).toMatchObject({ surname: '', facts: [] });
  });

  it('checks quotes from the translation as well', () => {
    const r = checkReading(look('Meine Mutter Anna starb 1912.', { translation: 'My mother Anna died in 1912.' }), raw([{ given: 'Anna', quote: 'My mother Anna died in 1912', facts: [fact('DEAT', 'My mother Anna died in 1912', { date: '1912' })] }]));
    expect(r.people[0].facts[0]).toMatchObject({ tag: 'DEAT', date: '1912' });
  });
});

describe('living people', () => {
  const reading = (p: Partial<RawPeople['people'][number]>, text = 'Anna Berg') => checkReading(look(text), raw([{ given: 'Anna', surname: 'Berg', quote: 'Anna Berg', ...p }]));
  it('treats someone new as living unless the material shows otherwise', () => {
    expect(seemsLiving(reading({}).people[0], reading({}), NOW)).toBe(true);
    expect(seemsLiving(reading({ living: 'no' }).people[0], reading({}), NOW)).toBe(false);
    const old = reading({ facts: [fact('BIRT', 'Anna Berg 1880', { date: '1880' })] }, 'Anna Berg 1880');
    expect(seemsLiving(old.people[0], old, NOW)).toBe(false);
  });
});

describe('planIntake', () => {
  const reading = checkReading(look(TEST_LETTER), readPlainSentences(TEST_LETTER));
  const ruth = person('ruth', 'Ruth', 'Harrow', { gender: 'female' });

  it('matches the tree, adds the rest, joins them, and cites the letter', () => {
    const index = buildFamilyIndex([ruth], []);
    const choices = suggestChoices(reading, index, null, NOW);
    expect(choices.find((c) => c.given === 'Ruth')).toMatchObject({ matchId: 'ruth', include: true });
    expect(choices.find((c) => c.given === 'Silas')).toMatchObject({ matchId: null, living: false });
    const plan = planIntake(reading, choices, index, run);
    const created = plan.steps.flatMap((s) => s.create);
    expect(created.map((p) => p.firstName)).toEqual(['Silas', 'Lydia']);
    expect(created[0]).toMatchObject({ birthDateText: '1861', birthPlace: 'Dunmore', living: false });
    expect(created[0].facts[0].citations?.[0]).toMatchObject({ sourceId: plan.source.id, sourceTitle: 'Letter, 1933 (family papers)' });
    expect(plan.steps.flatMap((s) => s.relate).map((r) => r.person2Id)).toEqual(['ruth', 'ruth']);
    expect(JSON.stringify(plan.steps.flatMap((s) => s.relate))).not.toContain('Silas');
    expect(plan.steps.every((s) => s.create.length + s.fill.length <= 1)).toBe(true);
  });

  it('keeps life dates of living people out of the journal', () => {
    const plan = planIntake(reading, suggestChoices(reading, buildFamilyIndex([], []), null, NOW), buildFamilyIndex([], []), run);
    expect(JSON.stringify(plan.steps.map((s) => s.entry))).not.toMatch(/1861|Dunmore/);
  });

  it('never gives someone a second father or an impossible one', () => {
    const other = person('pa', 'Amos', 'Harrow', { gender: 'male' });
    const index = buildFamilyIndex([ruth, other], [parent('pa', 'ruth')]);
    const plan = planIntake(reading, suggestChoices(reading, index, null, NOW), index, run);
    expect(plan.steps.flatMap((s) => s.relate)).toHaveLength(1);
    expect(plan.skipped[0]).toMatch(/already has another father/);
  });

  it('leaves the tree alone where they disagree, and says so', () => {
    const silas = person('silas', 'Silas', 'Harrow', { gender: 'male', birthDateText: '1858' });
    const index = buildFamilyIndex([ruth, silas], [parent('silas', 'ruth')]);
    const choices = suggestChoices(reading, index, null, NOW).map((c) => (c.given === 'Silas' ? { ...c, matchId: 'silas' } : c));
    const plan = planIntake(reading, choices, index, run);
    expect(plan.conflicts[0]).toMatch(/1858/);
    expect(plan.steps.flatMap((s) => s.create).map((p) => p.firstName)).toEqual(['Lydia']);
  });

  it('joins a brother or sister through known parents, and otherwise only mentions it', () => {
    const text = 'Ruth Harrow and her brother Amos Harrow';
    const siblings = checkReading(look(text), raw([{ given: 'Ruth', surname: 'Harrow', quote: text }, { given: 'Amos', surname: 'Harrow', quote: text }], [{ relation: 'sibling', quote: text }]));
    const known = buildFamilyIndex([ruth, person('ma', 'Lydia', 'Harrow', { gender: 'female' })], [parent('ma', 'ruth')]);
    expect(planIntake(siblings, suggestChoices(siblings, known, null, NOW), known, run).steps.flatMap((s) => s.relate)).toMatchObject([{ person1Id: 'ma' }]);
    const alone = buildFamilyIndex([ruth], []);
    const plan = planIntake(siblings, suggestChoices(siblings, alone, null, NOW), alone, run);
    expect(plan.steps.flatMap((s) => s.relate)).toHaveLength(0);
    expect(plan.skipped[0]).toMatch(/brothers or sisters/);
  });

  it('uses the home person for someone who speaks without giving a name', () => {
    const told = checkReading(look('My father Silas Harrow kept bees.', { kind: 'memories', date: '' }), readPlainSentences('My father Silas Harrow kept bees.'));
    const choices = suggestChoices(told, buildFamilyIndex([ruth], []), 'ruth', NOW);
    expect(choices.find((c) => !c.given)).toMatchObject({ matchId: 'ruth', include: true });
  });

  it('leaves out anyone the family unticks, with their links', () => {
    const index = buildFamilyIndex([ruth], []);
    const plan = planIntake(reading, suggestChoices(reading, index, null, NOW).map((c) => ({ ...c, include: c.given !== 'Silas' && c.include })), index, run);
    expect(plan.steps.flatMap((s) => s.create).map((p) => p.firstName)).toEqual(['Lydia']);
    expect(plan.steps.flatMap((s) => s.relate)).toHaveLength(1);
  });
});

describe('undoing what was filled in', () => {
  it('takes back family notes and citations but keeps the ones that were there', () => {
    const empty = { places: [], altNames: [] } as unknown as ProfileValues;
    const before = { ...EMPTY_GENEALOGY, notes: ['Mine'], citations: [{ sourceId: 's1', sourceTitle: 'Bible' }] };
    const result = planFill('p', empty, before, { notes: ['Told by the family'], citations: [{ sourceId: 'family-x', sourceTitle: 'Letter' }] });
    expect(result.genealogy).toMatchObject({ notes: ['Mine', 'Told by the family'] });
    const after = planUnfill(empty, result.genealogy, result.filled).genealogy;
    expect(after).toMatchObject({ notes: ['Mine'], citations: [{ sourceId: 's1' }] });
  });
});

describe('files', () => {
  it('goes by the bytes, not by the name', () => {
    expect(realType(new TextEncoder().encode('%PDF-1.7'))).toBe('application/pdf');
    expect(realType(new Uint8Array([0xff, 0xd8, 0xff]))).toBe('image/jpeg');
    expect(realType(new TextEncoder().encode('<svg onload="x">'))).toBeNull();
  });
  it('knows where the storage rules let an original go', () => {
    const mb = 1024 * 1024;
    expect(folderFor({ type: 'image/jpeg', size: mb }, true)).toBe('photos');
    expect(folderFor({ type: 'image/jpeg', size: 12 * mb }, true)).toBe('documents');
    expect(folderFor({ type: 'image/heic', size: mb }, false)).toBe('photos');
    expect(folderFor({ type: 'application/pdf', size: mb }, true)).toBe('documents');
    expect(folderFor({ type: 'application/pdf', size: 30 * mb }, false)).toBeNull();
  });
});

describe('who is who', () => {
  const ruth = person('ruth', 'Ruth', 'Harrow', { gender: 'female', birthDateText: '1951', isLiving: true });
  const tree = buildFamilyIndex([ruth], []);
  const teller = raw([{ given: 'Ruth', surname: 'Harrow', is_teller: true, quote: 'Your loving sister, Ruth Harrow' }]);

  it('never takes the writer of an old letter for someone born after it', () => {
    const letter = checkReading(look('Your loving sister, Ruth Harrow'), teller);
    expect(suggestChoices(letter, tree, 'ruth', NOW)[0].matchId).toBeNull();
    expect(suggestChoices({ ...letter, date: '1975' }, tree, null, NOW)[0].matchId).toBe('ruth');
  });

  it('takes the person telling a memory for the home person, but not the writer of a paper', () => {
    const unnamed = raw([{ is_teller: true, quote: 'I grew up on the farm' }]);
    expect(suggestChoices(checkReading(look('I grew up on the farm', { kind: 'memories', date: '' }), unnamed), tree, 'ruth', NOW)[0].matchId).toBe('ruth');
    expect(suggestChoices(checkReading(look('I grew up on the farm', { date: '' }), unnamed), tree, 'ruth', NOW)[0].matchId).toBeNull();
  });
});

describe('long memories', () => {
  it('are cut between sentences, with nothing lost', () => {
    const text = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} is about the farm.`).join(' ');
    const parts = splitText(text, 500);
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.every((p) => p.length <= 500 && p.endsWith('farm.'))).toBe(true);
    expect(parts.join(' ')).toBe(text);
    expect(splitText('  ')).toEqual([]);
    expect(splitText('x'.repeat(1200), 500).join('')).toHaveLength(1200);
  });
});
