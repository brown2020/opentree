import { describe, expect, it } from 'vitest';
import { packIntoBatches, RULES_SAFE_BATCH, runWithConcurrency } from './batching';

describe('packIntoBatches', () => {
  it('keeps every batch within the rules-safe limit without splitting groups', () => {
    const groups = [
      ...Array.from({ length: 303 }, (_, i) => [`s${i}`]),
      ...Array.from({ length: 3064 }, (_, i) => [`p${i}`, `p${i}-profile`, `p${i}-genealogy`]),
      ...Array.from({ length: 4587 }, (_, i) => [`r${i}`]),
    ];
    const batches = packIntoBatches(groups);
    expect(batches.flat()).toHaveLength(303 + 3064 * 3 + 4587);
    expect(Math.max(...batches.map((b) => b.length))).toBeLessThanOrEqual(RULES_SAFE_BATCH);
    for (const batch of batches) {
      const people = new Set(batch.filter((op) => op.startsWith('p')).map((op) => op.split('-')[0]));
      for (const p of people) expect(batch.filter((op) => op.split('-')[0] === p)).toHaveLength(3);
    }
  });

  it('rejects groups larger than a batch', () => {
    expect(() => packIntoBatches([Array.from({ length: 11 }, (_, i) => i)])).toThrow();
  });
});

describe('runWithConcurrency', () => {
  it('runs every item with bounded concurrency', async () => {
    let active = 0;
    let peak = 0;
    const done: number[] = [];
    await runWithConcurrency(Array.from({ length: 50 }, (_, i) => i), 8, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 1));
      done.push(n);
      active--;
    });
    expect(done.sort((a, b) => a - b)).toEqual(Array.from({ length: 50 }, (_, i) => i));
    expect(peak).toBeLessThanOrEqual(8);
  });

  it('stops starting new work after a failure and rethrows it', async () => {
    const started: number[] = [];
    await expect(
      runWithConcurrency(Array.from({ length: 100 }, (_, i) => i), 4, async (n) => {
        started.push(n);
        if (n === 5) throw new Error('denied');
        await new Promise((r) => setTimeout(r, 1));
      })
    ).rejects.toThrow('denied');
    expect(started.length).toBeLessThan(20);
  });
});
