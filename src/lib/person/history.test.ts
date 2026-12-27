import { describe, expect, it } from 'vitest';
import { dateSortKey, parseGedcomDate } from '@/lib/gedcom/date';
import { regionOf, worldMoments } from './history';
import type { LifeEvent } from './lifeEvents';

const event = (tag: string, rawDate: string, place?: string, extra: Partial<LifeEvent> = {}): LifeEvent => ({
  key: tag + rawDate, tag, label: tag, rawDate, date: rawDate, place, sortKey: dateSortKey(parseGedcomDate(rawDate)), citations: [], notes: [], kind: 'fact', ...extra,
});
const texts = (events: LifeEvent[], living = false) => worldMoments(events, living).map((m) => m.text).join('\n');

describe('regionOf', () => {
  it.each([
    ['Harwich, Essex, England', 'EN'],
    ['Duxbury, Massachusetts, United States', 'NE'],
    ['Portland, Maine', 'NE'],
    ['Maine, France', 'FR'],
    ['Richmond, Virginia', 'US'],
    ['Cork, Ireland', 'IE'],
    ['Glasgow, Scotland, United Kingdom', 'SCT'],
    ['Atlantis', null],
    [undefined, null],
  ])('%s', (place, region) => expect(regionOf(place)).toBe(region));
});

describe('worldMoments', () => {
  it('follows the person from one country to another', () => {
    const life = [event('BIRT', '1825', 'Cork, Ireland'), event('RESI', '1850', 'Boston, Massachusetts, United States'), event('DEAT', '1890', 'Boston, Massachusetts, United States')];
    expect(texts(life)).toContain('Great Famine');
    expect(texts(life)).toContain('Civil War');
    expect(texts([life[0], event('DEAT', '1890', 'Cork, Ireland')])).not.toContain('Civil War');
  });

  it('stays inside the lifetime', () => {
    expect(texts([event('BIRT', '1870', 'Boston, Massachusetts'), event('DEAT', '1880')])).not.toMatch(/Civil War|World War/);
  });

  it('does not repeat what their own events already tell', () => {
    const passenger = (label: string) => [event('BIRT', '1599', 'Harwich, England'), event('EVEN', '1620', undefined, { label }), event('DEAT', '1687', 'Duxbury, Massachusetts')];
    expect(texts(passenger('Moved'))).toContain('Mayflower');
    expect(texts(passenger('Sailed on the Mayflower'))).not.toContain('Mayflower');
  });

  it('says nothing without a birth year or a known country', () => {
    expect(worldMoments([event('DEAT', '1890', 'Cork, Ireland')], false)).toEqual([]);
    expect(worldMoments([event('BIRT', '1820', 'Somewhere'), event('DEAT', '1890')], false)).toEqual([]);
  });

  it('never shows more than the limit, oldest first', () => {
    const moments = worldMoments([event('BIRT', '1840', 'Ohio, United States'), event('DEAT', '1946')], false);
    expect(moments).toHaveLength(5);
    expect(moments.map((m) => m.from)).toEqual([...moments.map((m) => m.from)].sort((a, b) => a - b));
  });
});
