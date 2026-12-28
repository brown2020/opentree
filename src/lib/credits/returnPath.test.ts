import { describe, expect, it } from 'vitest';
import { safeReturnPath } from './returnPath';

describe('safeReturnPath', () => {
  it('goes back to pages of this app', () => {
    expect(safeReturnPath('/tree/abc?research=p1#x')).toBe('/tree/abc?research=p1#x');
    expect(safeReturnPath('/credits')).toBe('/credits');
  });

  it('never leaves the app or loops back into paying', () => {
    for (const path of [null, '', 'https://evil.example', '//evil.example', '/\\evil.example', '/a\\b', '/\t/evil.example', 'javascript:alert(1)', '/credits/success?payment_intent=x', '/credits/checkout?amount=999', '/login', '/x/../login']) {
      expect(safeReturnPath(path), String(path)).toBe('/');
    }
  });
});
