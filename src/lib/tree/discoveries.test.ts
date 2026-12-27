import { describe, expect, it } from 'vitest';
import type { FamousDescendant } from '@/lib/research/types';
import { person } from '@/lib/research/testkit';
import type { Person, Relationship } from '@/lib/types';
import { closestCousins, descentFrom, directLine, familyRecords, findVoyagers, founders, itemsOf, relateFamous } from './discoveries';
import { buildFamilyIndex } from './familyIndex';

const rel = (parent: string, child: string, pedigree?: 'adopted') => ({ id: `${parent}-${child}`, type: 'parent-child', person1Id: parent, person2Id: child, pedigree }) as Relationship;
const people: Person[] = [
  person('me', 'Ann', 'Tester', { isLiving: true }),
  person('dad', 'Bob', 'Tester', { birthDateText: '1900', deathDateText: '1980' }),
  person('gran', 'Cat', 'Alden', { birthDateText: '1870', deathDateText: '1955' }),
  person('r-wd-Q6218491', 'John', 'Alden', { birthDateText: 'ABT 1599', deathDateText: '12 SEP 1687' }),
  person('step', 'Priscilla', 'Mullins', { birthDateText: 'ABT 1602', deathDateText: '1685' }),
  person('namesake', 'Stephen', 'Hopkins', { birthDateText: '1581', birthPlace: 'Hampshire, England' }),
  person('later', 'Edward', 'Fuller', { birthDateText: '1820', deathDateText: '1890' }),
];
const index = buildFamilyIndex(people, [rel('dad', 'me'), rel('gran', 'dad'), rel('r-wd-Q6218491', 'gran'), rel('step', 'gran', 'adopted')]);
const line = directLine(index, 'me');

const famous = (id: string, path: string[], fame = 50): FamousDescendant => ({ id, name: id, gender: 'female', died: 1950, fame, path: path.map((p) => ({ id: p, name: p })) });

describe('discoveries', () => {
  it('follows birth parents only', () => {
    expect([...line].map(([id, { gen }]) => [id, gen])).toEqual([['me', 0], ['dad', 1], ['gran', 2], ['r-wd-Q6218491', 3]]);
    expect(descentFrom(line, 'r-wd-Q6218491')).toEqual(['r-wd-Q6218491', 'gran', 'dad', 'me']);
  });

  it('recognizes passengers by source or by name and dates, and not by name alone', () => {
    expect(findVoyagers(index, 'me', line)).toEqual([
      { ship: 'Mayflower', personId: 'r-wd-Q6218491', basis: 'source', relation: 'Great-grandparent', direct: true },
      { ship: 'Mayflower', personId: 'step', basis: 'name', relation: expect.any(String), direct: false },
    ]);
    // Research says this is another John Alden, so his name no longer counts.
    const other = buildFamilyIndex([person('x', 'John', 'Alden', { birthDateText: '1599', deathDateText: '1687' })], []);
    expect(findVoyagers(other, null, new Map())).toHaveLength(1);
    expect(findVoyagers(other, null, new Map(), new Map([['x', new Set(['wd:Q1'])]]))).toEqual([]);
  });

  it('looks up the furthest identified ancestors once', () => {
    const links = new Map([['gran', new Set(['wd:Q5'])]]);
    expect(itemsOf('gran', links)).toEqual(['Q5']);
    expect(founders(index, line, links)).toEqual([{ personId: 'r-wd-Q6218491', item: 'Q6218491', gen: 3 }]);
  });

  it('names a famous relative by the nearest shared ancestor', () => {
    const inTree = (item: string) => ({ Q6218491: 'r-wd-Q6218491', Q5: 'gran' })[item];
    const far = relateFamous(famous('Q9', ['Q6218491', 'Q7', 'Q8', 'Q9']), line, inTree)!;
    expect([far.label, far.sharedId]).toEqual(['2nd cousin', 'r-wd-Q6218491']);
    const near = relateFamous(famous('Q9', ['Q6218491', 'Q5', 'Q9']), line, inTree)!;
    expect([near.label, near.sharedId, near.path.length]).toEqual(['Aunt', 'gran', 2]);
    expect(relateFamous(famous('Q5', ['Q6218491', 'Q5']), line, inTree)).toBeNull();
    expect(relateFamous(famous('Q9', ['Q1', 'Q9']), line, inTree)).toBeNull();
    expect(closestCousins([far, near, { ...far, person: famous('Q10', [], 90) }]).map((c) => [c.person.id, c.label])).toEqual([['Q10', '2nd cousin'], ['Q9', 'Aunt']]);
  });

  it('keeps living people out of family records', () => {
    expect(familyRecords(index, line)).toEqual([
      { title: 'Earliest birth', value: '1599', personId: 'r-wd-Q6218491' },
      { title: 'Longest life', value: 'About 88 years', personId: 'r-wd-Q6218491' },
    ]);
  });
});
