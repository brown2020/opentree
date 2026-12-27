import { describe, expect, it } from 'vitest';
import { archiveGuide, countryCode } from './archives';

describe('choosing archives by place', () => {
  it.each([
    [['Hopkinton, Merrimack, New Hampshire'], 'us'], [['Kent, Litchfield, Connecticut, USA'], 'us'], [['Winchester, Hampshire, England'], 'gb'], [['Bathurst, New South Wales'], 'au'],
    [['Trondheim, Norway', 'Bergen, Norge'], 'no'], [['Essen, Germany', 'Buffalo, New York'], undefined], [['Somewhere'], undefined],
  ])('%j is in %s', (places, country) => expect(countryCode(places)).toBe(country));

  it('names the records of each country a life passed through, and says when it is unknown', () => {
    const both = archiveGuide(['Trondheim, Norway', 'Decorah, Iowa'], 1850);
    expect(both).toMatch(/- Norway:[\s\S]*- United States:/);
    expect(archiveGuide([], null)).toMatch(/country is not known/);
  });
});
