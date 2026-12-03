import { describe, expect, it } from 'vitest';
import { recordSearchLinks } from './searchLinks';
import { fixtureInput, FIXTURE_NOW } from './testFixture';

const { persons } = fixtureInput();
const byId = (id: string) => persons.find((p) => p.id === id)!;

describe('recordSearchLinks', () => {
  it('builds prefilled searches from the tree for a deceased person', () => {
    const links = recordSearchLinks(byId('I1'), FIXTURE_NOW);
    expect(links.map((l) => l.label)).toEqual(['FamilySearch records', 'Find a Grave', 'Chronicling America']);
    const fs = new URL(links[0].url);
    expect(fs.hostname).toBe('www.familysearch.org');
    expect(fs.searchParams.get('q.givenName')).toBe('John');
    expect(fs.searchParams.get('q.surname')).toBe('Brown');
    expect(fs.searchParams.get('q.birthLikeDate.from')).toBe('1848');
    expect(fs.searchParams.get('q.birthLikePlace')).toBe('Cork, County Cork, Ireland');
    expect(new URL(links[1].url).searchParams.get('deathyear')).toBe('1920');
    expect(new URL(links[2].url).searchParams.get('date2')).toBe('1921');
  });

  it('gives living people no links', () => {
    expect(recordSearchLinks(byId('I5'), FIXTURE_NOW)).toEqual([]);
  });
});
