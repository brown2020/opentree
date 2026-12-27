import { describe, expect, it } from 'vitest';
import { buildFamilyIndex } from '@/lib/tree/familyIndex';
import { createEngine, findSeeds, ResearchError } from './engine';
import { DEFAULT_OPTIONS, foldJournal, type ResearchState } from './journal';
import { childOf, external, fakeIO, fakeStore, parent, person, spouseOf, world, type FakeStore } from './testkit';
import type { ArchiveRecord, ExternalPerson } from './types';

const names = (store: FakeStore) => store.persons.map((p) => `${p.firstName} ${p.lastName}`).sort();
const parentsOf = (store: FakeStore, id: string) =>
  store.relationships.filter((r) => r.type === 'parent-child' && r.person2Id === id).map((r) => store.persons.find((p) => p.id === r.person1Id)?.firstName).sort();

/** Six generations of invented Fennimores. */
function lineOf(generations: number): ExternalPerson[] {
  const people: ExternalPerson[] = [];
  for (let g = 0; g < generations; g++) {
    const born = 1850 - g * 30;
    const up = g + 1 < generations;
    people.push(external(100 + g, `Asa${g}`, 'Fennimore', born, born + 60, { gender: 'male', birth: { date: String(born), year: born, place: { name: 'Elmcroft, Somewhere', lat: 42, lon: -71 } }, parents: up ? [parent(101 + g, 'father'), parent(201 + g, 'mother')] : [] }));
    if (g > 0) people.push(external(200 + g, `Ruth${g}`, 'Quillon', born + 2, born + 50, { gender: 'female', spouses: [{ id: `wd:Q${100 + g}`, role: 'spouse', strength: 'cited' }] }));
  }
  return people;
}

function setup(store: FakeStore, sources: Parameters<typeof fakeIO>[1], state: ResearchState = foldJournal(store.journal)) {
  const io = fakeIO(store, sources);
  return { io, state, engine: createEngine({ io, state, userId: 'u1', familySearch: false, onChange: () => undefined }) };
}

const start = () => fakeStore([
  person('me', 'Living', 'Person', { isLiving: true }),
  person('asa', 'Asa0', 'Fennimore', { gender: 'male', birthDateText: '1850', birthPlace: 'Elmcroft', deathDateText: '1910' }),
], [childOf('asa', 'me')]);

describe('research engine', () => {
  it('climbs every generation from one deceased ancestor and cites each link', async () => {
    const store = start();
    const { engine, state } = setup(store, { people: world(lineOf(6)) });
    await engine.start('me', { ...DEFAULT_OPTIONS, siblings: false });
    expect(store.persons).toHaveLength(2 + 10);
    expect(parentsOf(store, 'asa')).toEqual(['Asa1', 'Ruth1']);
    expect(parentsOf(store, 'r-wd-Q104')).toEqual(['Asa5', 'Ruth5']);
    expect(state.latest).toMatchObject({ state: 'finished', pending: [] });
    const link = store.relationships.find((r) => r.person2Id === 'asa');
    expect(link?.citations?.[0]).toMatchObject({ sourceTitle: 'Wikidata', url: 'https://www.wikidata.org/wiki/Q101' });
    expect(link?.notes?.[0]).toContain('Parish history');
    // Couples are linked because the source says so.
    expect(store.relationships.filter((r) => r.type === 'spouse')).toHaveLength(5);
    // Security rules allow at most ten writes in one commit.
    expect(store.maxWrites).toBeLessThanOrEqual(10);
  });

  it('never sends a living person to a source', async () => {
    const store = start();
    const { engine } = setup(store, { people: world(lineOf(3)) });
    await engine.start('me', DEFAULT_OPTIONS);
    expect(JSON.stringify(store.lookups)).not.toContain('Living');
  });

  it('explains why it cannot start without a deceased ancestor', async () => {
    const store = fakeStore([person('me', 'Living', 'Person', { isLiving: true })]);
    await expect(setup(store, {}).engine.start('me', DEFAULT_OPTIONS)).rejects.toThrow(ResearchError);
    expect(store.journal).toHaveLength(0);
  });

  it('leaves out possibly living relatives', async () => {
    const store = start();
    const people = lineOf(2);
    people.push(external(900, 'Young', 'Fennimore', 1990, null, { parents: [parent(101, 'father')] }));
    people.push(external(901, 'Undated', 'Fennimore', null, null, { parents: [parent(101, 'father')] }));
    people.push(external(902, 'Old', 'Fennimore', 1848, 1900, { parents: [parent(101, 'father')] }));
    await setup(store, { people: world(people) }).engine.start('me', DEFAULT_OPTIONS);
    expect(names(store)).toContain('Old Fennimore');
    expect(names(store).join()).not.toMatch(/Young|Undated/);
  });

  it('resumes from the journal after a reload without repeating or duplicating', async () => {
    const store = start();
    const sources = { people: world(lineOf(8)) };
    const first = setup(store, sources);
    let commits = 0;
    store.beforeCommit = () => { if (++commits === 4) throw new Error('Tab closed'); };
    await expect(first.engine.start('me', { ...DEFAULT_OPTIONS, siblings: false })).rejects.toThrow('Tab closed');
    const before = store.persons.length;
    store.beforeCommit = undefined;

    const second = setup(store, sources);
    expect(second.state.latest?.state).toBe('running');
    expect(second.state.latest?.pending.length).toBeGreaterThan(0);
    await second.engine.resume();
    expect(store.persons.length).toBeGreaterThan(before);
    expect(store.persons).toHaveLength(2 + 14);
    expect(new Set(store.persons.map((p) => p.id)).size).toBe(store.persons.length);
    expect(new Set(store.relationships.map((r) => r.id)).size).toBe(store.relationships.length);
  });

  it('pauses, and keeps going when asked', async () => {
    const store = start();
    const { engine, state } = setup(store, { people: world(lineOf(8)) });
    await engine.start('me', { maxPeople: 4, maxGenerations: 12, siblings: false });
    expect(state.latest?.state).toBe('finished');
    expect(state.latest!.adds.length).toBeLessThanOrEqual(5);
    expect(state.latest!.pending.length).toBeGreaterThan(0);
    await engine.resume({ maxPeople: 100 });
    expect(store.persons).toHaveLength(2 + 14);
  });

  it('keeps the user’s own parents and asks when they differ', async () => {
    const store = start();
    store.persons.push(person('mine', 'Bartholomew', 'Fennimore', { gender: 'male', birthDateText: '1795' }));
    store.relationships.push(childOf('mine', 'asa'));
    const { engine, state } = setup(store, { people: world(lineOf(4)) });
    await engine.start('me', { ...DEFAULT_OPTIONS, siblings: false });
    expect(parentsOf(store, 'asa')).toEqual(['Bartholomew', 'Ruth1']);
    const [review] = state.latest!.reviews;
    expect(review).toMatchObject({ kind: 'same', personId: 'mine', name: 'Asa1 Fennimore' });
    await engine.resolve(review.id, false);
    expect(state.latest!.reviews).toHaveLength(0);
    // The answer is remembered by the next run.
    const again = setup(store, { people: world(lineOf(4)) });
    await again.engine.start('me', DEFAULT_OPTIONS);
    expect(again.state.latest!.reviews).toHaveLength(0);
  });

  it('continues up the line when the user confirms a match', async () => {
    const store = start();
    const people = lineOf(4);
    people[0].parents[0] = parent(101, 'father', 'disputed');
    const { engine, state } = setup(store, { people: world(people) });
    await engine.start('me', { ...DEFAULT_OPTIONS, siblings: false });
    expect(parentsOf(store, 'asa')).toEqual(['Ruth1']);
    await engine.resolve(state.latest!.reviews[0].id, true);
    await engine.resume();
    expect(parentsOf(store, 'asa')).toEqual(['Asa1', 'Ruth1']);
    expect(names(store)).toContain('Asa3 Fennimore');
  });

  it('matches parents already in the tree instead of adding them again, and fills only blanks', async () => {
    const store = start();
    store.persons.push(person('dad', 'Asa1', 'Fennimore', { gender: 'male', birthDateText: '1820', birthPlace: 'My own note' }));
    store.relationships.push(childOf('dad', 'asa'));
    await setup(store, { people: world(lineOf(3)) }).engine.start('me', { ...DEFAULT_OPTIONS, siblings: false });
    expect(names(store).filter((n) => n === 'Asa1 Fennimore')).toHaveLength(1);
    expect(store.persons.find((p) => p.id === 'dad')).toMatchObject({ birthPlace: 'My own note', deathDateText: '1880' });
    expect(parentsOf(store, 'dad')).toEqual(['Asa2', 'Ruth2']);
  });

  it('joins branches that share an ancestor', async () => {
    const people = [
      external(1, 'Root', 'Aldous', 1850, 1900, { parents: [parent(2, 'father'), parent(3, 'mother')] }),
      external(2, 'Fa', 'Aldous', 1820, 1880, { gender: 'male', parents: [parent(4, 'father')] }),
      external(3, 'Mo', 'Aldous', 1822, 1880, { gender: 'female', parents: [parent(4, 'father')] }),
      external(4, 'Shared', 'Aldous', 1790, 1850, { gender: 'male' }),
    ];
    const store = fakeStore([person('root', 'Root', 'Aldous', { birthDateText: '1850', deathDateText: '1900' })]);
    await setup(store, { people: world(people) }).engine.start('root', { ...DEFAULT_OPTIONS, siblings: false });
    expect(names(store).filter((n) => n === 'Shared Aldous')).toHaveLength(1);
    expect(store.relationships.filter((r) => r.person1Id === 'r-wd-Q4').map((r) => r.person2Id).sort()).toEqual(['r-wd-Q2', 'r-wd-Q3']);
  });

  it('rejects impossible parents and does not re-add people the user deleted', async () => {
    const store = start();
    const people = lineOf(3);
    people.find((p) => p.id === 'wd:Q101')!.birth = { date: '1845', year: 1845 };
    const { engine, state } = setup(store, { people: world(people) });
    await engine.start('me', { ...DEFAULT_OPTIONS, siblings: false });
    expect(parentsOf(store, 'asa')).toEqual(['Ruth1']);
    expect(state.latest!.feed.some((f) => f.text.startsWith('Left out Asa1'))).toBe(true);

    store.persons = store.persons.filter((p) => p.id !== 'r-wd-Q201');
    store.relationships = store.relationships.filter((r) => r.person1Id !== 'r-wd-Q201');
    await setup(store, { people: world(people) }).engine.start('me', { ...DEFAULT_OPTIONS, siblings: false });
    expect(parentsOf(store, 'asa')).toEqual([]);
  });

  it('adds siblings once and not when they are already recorded', async () => {
    const store = start();
    store.persons.push(person('sis', 'Abigail', 'Fennimore', { birthDateText: '1848', deathDateText: '1900' }), person('dad', 'Asa1', 'Fennimore', { gender: 'male', birthDateText: '1820' }));
    store.relationships.push(childOf('dad', 'asa'), childOf('dad', 'sis'));
    const people = lineOf(2);
    people.push(external(300, 'Abigail', 'Fennimore', 1848, 1900, { parents: [parent(101, 'father')] }), external(301, 'Silas', 'Fennimore', 1852, 1900, { parents: [parent(101, 'father'), parent(201, 'mother')] }));
    await setup(store, { people: world(people) }).engine.start('me', DEFAULT_OPTIONS);
    expect(names(store).filter((n) => n === 'Abigail Fennimore')).toHaveLength(1);
    expect(parentsOf(store, 'r-wd-Q301')).toEqual(['Asa1', 'Ruth1']);
  });

  it('retries a source that fails, then leaves the work queued', async () => {
    const store = start();
    store.failNext = 2;
    const ok = setup(store, { people: world(lineOf(3)) });
    await ok.engine.start('me', { ...DEFAULT_OPTIONS, siblings: false });
    expect(store.persons).toHaveLength(2 + 4);

    const down = start();
    down.failNext = 1000;
    const { engine, state } = setup(down, { people: world(lineOf(3)) });
    await engine.start('me', DEFAULT_OPTIONS);
    expect(engine.failures()).toBe(1);
    expect(state.latest!.pending).toHaveLength(1);
    down.failNext = 0;
    await engine.resume();
    expect(names(down)).toContain('Asa2 Fennimore');
  });

  it('adds a portrait and life story without replacing the user’s own', async () => {
    const people = [external(1, 'Root', 'Aldous', 1850, 1900, { article: 'Root Aldous', image: 'Root.jpg', birth: { date: '1850', year: 1850, place: { name: 'Elmcroft' } } })];
    const store = fakeStore([person('root', 'Root', 'Aldous', { birthDateText: '1850', deathDateText: '1900', bio: 'My words' })]);
    await setup(store, { people: world(people) }).engine.start('root', DEFAULT_OPTIONS);
    const root = store.persons[0];
    expect(root.bio).toBe('My words');
    expect(root.profilePhotoUrl).toContain('firebasestorage');
  });

  it('climbs through original marriage registers', async () => {
    const marriage = (id: string, year: number, groom: [string, string], bride: [string, string], ages: [number, number], parents: [string, string][]): ArchiveRecord => ({
      id: `tst:${id}`, url: `https://www.openarchieven.nl/tst:${id}/en`, kind: 'marriage', date: `3 MAY ${year}`, year, place: 'Dordrecht', archive: 'Test Archive', reference: `Register ${id}`, sourceType: 'BS Huwelijk',
      people: [
        { role: 'groom', given: groom[0], surname: groom[1], gender: 'male', birthYear: year - ages[0], birthDate: `ABT ${year - ages[0]}` },
        { role: 'bride', given: bride[0], surname: bride[1], gender: 'female', birthYear: year - ages[1], birthDate: `ABT ${year - ages[1]}` },
        ...(['groomFather', 'groomMother', 'brideFather', 'brideMother'] as const).map((role, i) => ({ role, given: parents[i][0], surname: parents[i][1], gender: i % 2 ? 'female' as const : 'male' as const })),
      ],
    });
    const store = fakeStore([
      person('jan', 'Jan', 'van Zomeren', { gender: 'male', birthDateText: '1860', birthPlace: 'Dordrecht', deathDateText: '1930' }),
      person('griet', 'Grietje', 'Bolwerk', { gender: 'female', birthDateText: '1862', deathDateText: '1931' }),
    ], [spouseOf('jan', 'griet')]);
    const marriages = [
      marriage('a', 1884, ['Jan', 'van Zomeren'], ['Grietje', 'Bolwerk'], [24, 22], [['Teunis', 'van Zomeren'], ['Neeltje', 'Kooiman'], ['Arie', 'Bolwerk'], ['N.N.', 'Onbekend']]),
      marriage('b', 1855, ['Teunis', 'van Zomeren'], ['Neeltje', 'Kooiman'], [25, 23], [['Klaas', 'van Zomeren'], ['Aaltje', 'Prins'], ['Gerrit', 'Kooiman'], ['Maria', 'Smit']]),
    ];
    const { engine, state } = setup(store, { marriages });
    await engine.start('jan', DEFAULT_OPTIONS);
    expect(names(store)).toEqual(['Aaltje Prins', 'Arie Bolwerk', 'Gerrit Kooiman', 'Grietje Bolwerk', 'Jan van Zomeren', 'Klaas van Zomeren', 'Maria Smit', 'Neeltje Kooiman', 'Teunis van Zomeren'].sort());
    const teunis = store.persons.find((p) => p.firstName === 'Teunis')!;
    expect(teunis.birthDateText).toBe('ABT 1830');
    expect(store.relationships.find((r) => r.type === 'spouse' && r.id !== 'jan+griet')).toMatchObject({ marriageDateText: '3 MAY 1855', marriagePlace: 'Dordrecht' });
    expect(state.latest!.adds.every((a) => a.confidence === 'strong')).toBe(true);
    expect(store.maxWrites).toBeLessThanOrEqual(10);
  });
});

describe('findSeeds', () => {
  it('returns deceased people on the direct line, nearest first', () => {
    const store = start();
    store.persons.push(person('gran', 'Ruth', 'Fennimore', { birthDateText: '1820', deathDateText: '1880' }), person('aunt', 'Not', 'Direct', { deathDateText: '1900' }));
    store.relationships.push(childOf('gran', 'asa'), childOf('gran', 'aunt'));
    expect(findSeeds(buildFamilyIndex(store.persons, store.relationships), 'me')).toEqual([{ id: 'asa', gen: 1 }, { id: 'gran', gen: 2 }]);
  });
});
