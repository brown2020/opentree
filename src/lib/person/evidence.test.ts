import { describe, expect, it } from 'vitest';
import { classifySource, gradeFact, summarizeEvidence } from './evidence';

describe('classifySource', () => {
  it('recognizes original records, indexes, compiled works, and family trees', () => {
    expect(classifySource({ sourceTitle: '1880 United States Federal Census' })).toBe('record');
    expect(classifySource({ sourceTitle: 'U.S., World War I Draft Registration Cards, 1917-1918' })).toBe('record');
    expect(classifySource({ sourceTitle: 'Massachusetts, U.S., Death Records, 1841-1915' })).toBe('index');
    expect(classifySource({ sourceTitle: 'U.S., Find a Grave Index, 1600s-Current' })).toBe('index');
    expect(classifySource({ sourceTitle: 'U.S., Social Security Death Index, 1935-2014' })).toBe('index');
    expect(classifySource({ sourceTitle: 'Ancestry Family Trees' })).toBe('tree');
    expect(classifySource({ sourceTitle: 'Public Member Trees' })).toBe('tree');
    expect(classifySource({ sourceTitle: 'Millennium File' })).toBe('authored');
    expect(classifySource({ sourceTitle: 'Smith family Bible' })).toBe('unknown');
    expect(classifySource({ sourceTitle: '' })).toBe('unknown');
  });
});

describe('gradeFact', () => {
  const census = { sourceTitle: '1880 United States Federal Census', sourceId: 'S1' };
  const death = { sourceTitle: 'Massachusetts, U.S., Death Records, 1841-1915', sourceId: 'S2' };
  const tree = { sourceTitle: 'Ancestry Family Trees', sourceId: 'S3' };

  it('grades by source kind and independence', () => {
    expect(gradeFact([]).grade).toBe('unsourced');
    expect(gradeFact([tree]).grade).toBe('weak');
    expect(gradeFact([tree, tree]).grade).toBe('weak');
    expect(gradeFact([death]).grade).toBe('moderate');
    expect(gradeFact([census]).grade).toBe('moderate');
    expect(gradeFact([census, death]).grade).toBe('strong');
    // Two citations of the same source are not independent.
    expect(gradeFact([census, { ...census, page: 'another page' }]).grade).toBe('moderate');
  });

  it('never counts family trees as independent sources', () => {
    expect(gradeFact([census, tree]).independentSources).toBe(1);
    expect(gradeFact([census, tree]).grade).toBe('moderate');
  });

  it('respects GEDCOM QUAY ratings', () => {
    expect(gradeFact([{ sourceTitle: 'Smith family Bible', quality: '3' }, death]).grade).toBe('strong');
    expect(gradeFact([{ ...census, quality: '0' }]).grade).toBe('weak');
  });

  it('summarizes grades', () => {
    expect(summarizeEvidence(['strong', 'weak', 'weak', 'unsourced'])).toEqual({ strong: 1, moderate: 0, weak: 2, unsourced: 1 });
  });
});
