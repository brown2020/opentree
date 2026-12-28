import { describe, expect, it } from 'vitest';
import { shortfall } from './shortfall';

describe('shortfall', () => {
  it('says nothing when the credits cover it', () => {
    expect(shortfall({ balance: 500, usable: 500, testMode: false }, 500)).toBeNull();
  });

  it('offers credits when there are too few, or when only free ones are left and the month is used up', () => {
    expect(shortfall({ balance: 100, usable: 100, testMode: false }, 500)).toEqual({ message: 'This can take up to 500 credits, and you have 100.', buy: true });
    expect(shortfall({ balance: 1000, usable: 0, testMode: false }, 500)).toMatchObject({ buy: true, message: expect.stringContaining('Credits you buy work right away') });
  });

  it('does not sell more test credits to someone they would not help', () => {
    expect(shortfall({ balance: 10_000, usable: 3000, testMode: true }, 5000)).toMatchObject({ buy: false });
  });
});
