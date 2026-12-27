import { describe, expect, it } from 'vitest';
import { personSchema } from './validation';

const person = { firstName: 'Ada', lastName: 'Quinn', gender: 'female', isLiving: false };
const accepts = (birthDateText: string) => personSchema.safeParse({ ...person, birthDateText }).success;

describe('typed dates', () => {
  it('accepts what people actually know: years, months, approximations, and ranges', () => {
    for (const text of ['', '1842', 'about 1842', 'abt. 1842', 'Mar 1842', '12 Mar 1842', 'March 12, 1842', 'between 1840 and 1845', 'bef. 1850', '(during the famine)']) {
      expect(accepts(text), text).toBe(true);
    }
  });

  it('rejects text that would be stored without meaning a date', () => {
    for (const text of ['eighteen forty', '32 Smarch 1842', '42']) expect(accepts(text), text).toBe(false);
  });
});
