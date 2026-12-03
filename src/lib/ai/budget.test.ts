import { describe, expect, it } from 'vitest';
import { committedUsd, EMPTY_MONTH, EMPTY_USER, estimateCostUsd, monthKey, RATE_LIMITS, RESERVATION_TTL_MS, reserve, settle } from './budget';

const NOW = Date.UTC(2026, 11, 3, 12);

describe('budget', () => {
  it('keys months in UTC and prices tokens', () => {
    expect(monthKey(new Date(Date.UTC(2026, 11, 31, 23, 59)))).toBe('2026-12');
    expect(estimateCostUsd('anthropic/claude-sonnet-5.5', 10_000, 1_000)).toBeCloseTo(0.03);
    // Unknown models are priced high so the cap errs on the safe side.
    expect(estimateCostUsd('acme/unknown', 10_000, 1_000)).toBeGreaterThan(0.05);
  });

  it('holds budget for running requests and refuses once the cap would be exceeded', () => {
    const first = reserve({ month: { ...EMPTY_MONTH, costUsd: 19.9 }, user: EMPTY_USER, requestId: 'a', maxCostUsd: 0.05, capUsd: 20, now: NOW });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(committedUsd(first.month, NOW)).toBeCloseTo(19.95);
    const second = reserve({ month: first.month, user: first.user, requestId: 'b', maxCostUsd: 0.06, capUsd: 20, now: NOW });
    expect(second).toMatchObject({ ok: false, code: 'budget_exhausted' });
  });

  it('settles actual cost and releases the hold', () => {
    const held = reserve({ month: EMPTY_MONTH, user: EMPTY_USER, requestId: 'a', maxCostUsd: 0.1, capUsd: 20, now: NOW });
    if (!held.ok) throw new Error('expected ok');
    const done = settle({ month: held.month, user: held.user, requestId: 'a', costUsd: 0.02, inputTokens: 5000, outputTokens: 800 });
    expect(done.month).toMatchObject({ costUsd: 0.02, requests: 1, inputTokens: 5000, outputTokens: 800, reservations: {} });
    expect(done.user).toMatchObject({ costUsd: 0.02, requests: 1, dayCount: 1 });
    const failed = settle({ month: done.month, user: done.user, requestId: 'x', costUsd: 0, inputTokens: 0, outputTokens: 0 });
    expect(failed.month.requests).toBe(1);
  });

  it('ignores holds from requests that died', () => {
    const month = { ...EMPTY_MONTH, costUsd: 19.5, reservations: { dead: { usd: 0.4, at: NOW - RESERVATION_TTL_MS - 1 } } };
    const r = reserve({ month, user: EMPTY_USER, requestId: 'a', maxCostUsd: 0.4, capUsd: 20, now: NOW });
    expect(r.ok).toBe(true);
    if (r.ok) expect(Object.keys(r.month.reservations)).toEqual(['a']);
  });

  it('rate-limits per user per minute and per day', () => {
    let user = EMPTY_USER;
    for (let i = 0; i < RATE_LIMITS.perMinute; i++) {
      const r = reserve({ month: EMPTY_MONTH, user, requestId: String(i), maxCostUsd: 0.01, capUsd: 20, now: NOW + i });
      if (!r.ok) throw new Error('expected ok');
      user = r.user;
    }
    const limited = reserve({ month: EMPTY_MONTH, user, requestId: 'x', maxCostUsd: 0.01, capUsd: 20, now: NOW + 10 });
    expect(limited).toMatchObject({ ok: false, code: 'rate_limited' });
    if (!limited.ok) expect(limited.retryAfterSeconds).toBeGreaterThan(0);
    expect(reserve({ month: EMPTY_MONTH, user, requestId: 'y', maxCostUsd: 0.01, capUsd: 20, now: NOW + 61_000 }).ok).toBe(true);

    const busyDay = { ...EMPTY_USER, day: '2026-12-03', dayCount: RATE_LIMITS.perDay };
    expect(reserve({ month: EMPTY_MONTH, user: busyDay, requestId: 'z', maxCostUsd: 0.01, capUsd: 20, now: NOW })).toMatchObject({ ok: false, code: 'rate_limited' });
    expect(reserve({ month: EMPTY_MONTH, user: busyDay, requestId: 'z', maxCostUsd: 0.01, capUsd: 20, now: NOW + 86_400_000 }).ok).toBe(true);
  });
});
