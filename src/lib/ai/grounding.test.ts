import { describe, expect, it } from 'vitest';
import { buildAiContext } from './context';
import { checkGrounding, citedIds, filterCitations } from './grounding';
import { fixtureInput } from './testFixture';

const ctx = buildAiContext(fixtureInput());

describe('checkGrounding', () => {
  it('accepts text that only uses tree facts', () => {
    const r = checkGrounding('John William Brown was born in Cork, Ireland, on 12 Mar 1850 [F1]. He worked as a carpenter in Lowell in the 1880s.', ctx);
    expect(r).toEqual({ unknownIds: [], unverified: [] });
  });

  it('flags invented years, names, places, and citations', () => {
    const r = checkGrounding('In 1847 he sailed from Liverpool with his brother Michael Brown [F1, F99]. Together they settled in Lowell.', ctx);
    expect(r.unknownIds).toEqual(['F99']);
    expect(r.unverified).toEqual(expect.arrayContaining(['1847', 'Liverpool', 'Michael']));
    expect(r.unverified).not.toContain('Together');
    expect(r.unverified).not.toContain('Lowell');
  });

  it('allows general archive vocabulary and demonyms', () => {
    expect(checkGrounding('Search the Irish Catholic parish registers on FamilySearch and the National Archives.', ctx).unverified).toEqual([]);
  });

  it('checks names that open a sentence when they are multi-word', () => {
    expect(checkGrounding('Thomas Byrne witnessed the marriage.', ctx).unverified).toEqual(['Thomas', 'Byrne']);
  });
});

describe('citations', () => {
  it('extracts bracketed IDs and filters unknown ones', () => {
    expect(citedIds('a [F1, S2] b [N1] c [see F3]')).toEqual(['F1', 'S2', 'N1', 'F3']);
    expect(filterCitations(['F1', 'F1', 'F999', ' S1 '], ctx)).toEqual(['F1', 'S1']);
  });
});
