import { describe, expect, it } from 'vitest';
import { decideMatch, sameParent, scoreMatch, type CandidatePerson, type KnownPerson } from './match';
import { givenNameSimilarity, splitDisplayName, surnameSimilarity } from './names';
import { checkParent, decideParent } from './plausibility';

const known = (over: Partial<KnownPerson> = {}): KnownPerson => ({ given: 'Obadiah', surname: 'Fennimore', gender: 'male', birthYear: 1802, deathYear: 1870, ...over });
const cand = (over: Partial<CandidatePerson> = {}): CandidatePerson => ({ given: 'Obadiah', surname: 'Fennimore', gender: 'male', birthYear: 1802, deathYear: 1870, ...over });
const decide = (k: KnownPerson, c: CandidatePerson, runnerUp = 0) => decideMatch(scoreMatch(k, c), runnerUp);

describe('names', () => {
  it('treats spelling and nickname variants as the same name', () => {
    expect(givenNameSimilarity('Betsy', 'Elizabeth Ann')).toBe(0.9);
    expect(givenNameSimilarity('J.', 'John')).toBe(0.6);
    expect(givenNameSimilarity('Mary', 'Martha')).toBe(0);
    expect(surnameSimilarity('van der Berg', 'Vanderberg')).toBe(1);
    expect(surnameSimilarity('Unknown', 'Unknown')).toBe(0);
  });
  it('splits display names', () => {
    expect(splitDisplayName('Captain Silas Van Horne Jr.')).toMatchObject({ given: 'Silas Jr.', surname: 'Van Horne' });
    expect(splitDisplayName('Maud of Elmcroft')).toMatchObject({ given: 'Maud', surname: 'of Elmcroft' });
    expect(splitDisplayName('Margaret (?)')).toMatchObject({ given: 'Margaret', surname: '' });
    expect(splitDisplayName('Mary Wynne (Wyne)')).toMatchObject({ given: 'Mary', surname: 'Wynne' });
  });
});

describe('matching', () => {
  it('accepts when two independent details agree', () => expect(decide(known(), cand())).toBe('accept'));
  it('asks when only one detail agrees', () => expect(decide(known({ deathYear: null }), cand({ deathYear: null }))).toBe('review'));
  it('ignores a namesake with nothing else in common', () => expect(decide(known({ birthYear: null, deathYear: null }), cand())).toBe('reject'));
  it('rejects a different generation', () => expect(decide(known(), cand({ birthYear: 1832, deathYear: 1899 }))).toBe('reject'));
  it('does not choose between two equally good candidates', () => expect(decide(known(), cand(), 84)).toBe('review'));
  it('never matches across recorded sexes', () => expect(scoreMatch(known(), cand({ gender: 'female' })).score).toBe(0));
  it('does not count a shared country as a shared place', () => {
    const same = scoreMatch(known({ birthPlace: 'Boston, United States' }), cand({ birthPlace: 'Dayton, United States' }));
    expect(same.agreements).not.toContain('Same birthplace');
  });
  it('recognizes a mother recorded under her married name', () => {
    expect(sameParent(known({ given: 'Ruth', surname: 'Fennimore', gender: 'female' }), cand({ given: 'Ruth', surname: 'Quillon', gender: 'female' }))).toBe('same');
    expect(sameParent(known(), cand({ given: 'Jabez', surname: 'Fennimore' }))).toBe('different');
  });
});

describe('parent plausibility', () => {
  const dates = { childBirth: 1850, parentBirth: 1820, parentDeath: 1880 };
  const link = { id: 'wd:Q1', role: 'father' as const, strength: 'cited' as const, basis: 'Parish history' };
  const base = { sourceName: 'Wikidata', childName: 'A', parentName: 'B', link, alternatives: 1, reciprocal: true, dates };
  it('knows what cannot be', () => {
    expect(checkParent({ ...dates, parentBirth: 1845, role: 'father' }).verdict).toBe('impossible');
    expect(checkParent({ ...dates, parentDeath: 1848, role: 'father' }).verdict).toBe('impossible');
    expect(checkParent({ ...dates, parentDeath: 1849, role: 'father' }).verdict).toBe('ok');
    expect(checkParent({ ...dates, parentDeath: 1849, role: 'mother' }).verdict).toBe('impossible');
    expect(checkParent({ ...dates, parentBirth: 1800, role: 'mother' }).verdict).toBe('odd');
  });
  it('saves supported links and says why', () => {
    expect(decideParent(base)).toMatchObject({ action: 'save', confidence: 'strong', why: expect.stringContaining('citing Parish history') });
    expect(decideParent({ ...base, link: { ...link, strength: 'stated', basis: undefined }, reciprocal: false })).toMatchObject({ action: 'save', confidence: 'fair', why: expect.stringContaining('lead to confirm') });
  });
  it('holds doubtful links for review', () => {
    expect(decideParent({ ...base, alternatives: 2 }).action).toBe('review');
    expect(decideParent({ ...base, link: { ...link, strength: 'disputed' } }).action).toBe('review');
    expect(decideParent({ ...base, dates: { ...dates, parentBirth: 1849 } }).action).toBe('skip');
  });
});
