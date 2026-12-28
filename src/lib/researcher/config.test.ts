import { describe, expect, it } from 'vitest';
import { nextDepth, RESEARCH_DEPTHS } from './config';

const size = (limit: number, usable?: number) => nextDepth([...RESEARCH_DEPTHS], limit, usable).id;

describe('nextDepth', () => {
  it('carries on at the size of the last run', () => {
    expect(size(2_500)).toBe('branch');
    expect(size(10_000)).toBe('family');
  });
  it('falls to the largest size the credits cover', () => {
    expect(size(10_000, 5_200)).toBe('branches');
    expect(size(2_500, 600)).toBe('standard');
  });
  it('offers the smallest when nothing is covered', () => expect(size(2_500, 40)).toBe('quick'));
});
