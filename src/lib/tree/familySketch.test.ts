import { describe, expect, it } from 'vitest';
import { personSchema } from '@/lib/utils/validation';
import { emptySketch, FAMOUS_FAMILIES, famousPlan, planSketch, type Sketch, type Slot } from './familySketch';

const NOW = new Date('2026-06-01');
const sketch = (people: Partial<Record<Slot, [name: string, born?: string, died?: string | true]>>): Sketch => {
  const all = emptySketch();
  for (const [slot, [name, born = '', died]] of Object.entries(people)) all[slot as Slot] = { name, born, hasDied: !!died, died: typeof died === 'string' ? died : '' };
  return all;
};
const planned = (s: Sketch) => {
  const result = planSketch(s, NOW);
  if ('errors' in result) throw new Error(JSON.stringify(result.errors));
  return result.plan;
};

describe('planSketch', () => {
  it('links three generations and names the tree after the first person', () => {
    const plan = planned(sketch({ self: ['Ada Quill'], f: ['Bram Quill', '1948'], m: ['Cora van der Berg'], ff: ['Dov Quill', 'about 1915', '1980'], fm: ['Edna Marsh', '', true] }));
    expect(plan.treeName).toBe('The Quill Family');
    expect(plan.people.map((p) => [p.slot, p.data.firstName, p.data.lastName, p.data.gender, p.data.isLiving])).toEqual([
      ['self', 'Ada', 'Quill', 'unknown', true],
      ['f', 'Bram', 'Quill', 'male', true],
      ['m', 'Cora', 'van der Berg', 'female', true],
      ['ff', 'Dov', 'Quill', 'male', false],
      ['fm', 'Edna', 'Marsh', 'female', false],
    ]);
    expect(plan.links).toEqual([
      { type: 'spouse', from: 'f', to: 'm' },
      { type: 'parent-child', from: 'f', to: 'self' },
      { type: 'spouse', from: 'ff', to: 'fm' },
      { type: 'parent-child', from: 'm', to: 'self' },
      { type: 'parent-child', from: 'ff', to: 'f' },
      { type: 'parent-child', from: 'fm', to: 'f' },
    ]);
    expect(plan.canResearch).toBe(true);
  });

  it('treats people as living unless they died or were born a century ago', () => {
    expect(planned(sketch({ self: ['Ada Quill', '1990'], f: ['Bram Quill', '1960'] })).canResearch).toBe(false);
    expect(planned(sketch({ self: ['Ada Quill', '1880'] })).canResearch).toBe(true);
  });

  it('leaves out grandparents whose child was cleared, rather than saving them unlinked', () => {
    expect(planned(sketch({ self: ['Ada Quill'], ff: ['Dov Quill'] })).people).toHaveLength(1);
  });

  it('points at the entry that needs fixing', () => {
    expect(planSketch(emptySketch(), NOW)).toEqual({ errors: { self: expect.any(String) } });
    expect(planSketch(sketch({ self: ['Ada Quill'], f: ['Bram'], m: ['Cora Berg', 'summer-ish'] }), NOW)).toEqual({ errors: { f: 'Enter a last name too', m: expect.stringContaining('1842') } });
  });
});

it('famous families are valid people who have died', () => {
  for (const person of FAMOUS_FAMILIES) {
    const { data } = famousPlan(person).people[0];
    expect(personSchema.safeParse(data).success).toBe(true);
    expect(data.isLiving).toBe(false);
  }
});
