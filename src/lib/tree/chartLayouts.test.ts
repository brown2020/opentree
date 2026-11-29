import { describe, expect, it } from 'vitest';
import { generateSyntheticGedcom } from '@/lib/gedcom/synthetic';
import { parseGedcomDocument } from '@/lib/gedcom/parser';
import { buildImportPlan } from '@/lib/gedcom/importPlan';
import { planToRecords } from '@/lib/gedcom/testRecords';
import { buildFamilyIndex, chartParents, siblingsOf } from './familyIndex';
import { CARD_HEIGHT, CARD_WIDTH, layoutDescendants, layoutPedigree } from './chartLayouts';

const plan = buildImportPlan(
  parseGedcomDocument(generateSyntheticGedcom({ people: 3050, seed: 42, currentYear: 2026 }).text),
  new Date(2026, 10, 29)
);
const records = planToRecords(plan);

function overlaps(nodes: { x: number; y: number }[], height: number) {
  const sorted = [...nodes].sort((a, b) => a.y - b.y || a.x - b.x);
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length && sorted[j].y < sorted[i].y + height; j++) {
      if (Math.abs(sorted[i].x - sorted[j].x) < CARD_WIDTH) return true;
    }
  }
  return false;
}

describe('chart layouts at 3,000+ people', () => {
  it('builds the family index quickly', () => {
    const started = performance.now();
    const index = buildFamilyIndex(records.persons, records.relationships);
    expect(performance.now() - started).toBeLessThan(500);
    expect(index.byId.size).toBe(records.persons.length);
  });

  it('lays out a 10-generation pedigree for the deepest person without overlaps', () => {
    const index = buildFamilyIndex(records.persons, records.relationships);
    const depth = (id: string, seen = new Set<string>()): number => {
      if (seen.has(id)) return 0;
      seen.add(id);
      const [f, m] = chartParents(index, id);
      return 1 + Math.max(f ? depth(f, seen) : 0, m ? depth(m, seen) : 0);
    };
    const root = records.persons.map((p) => p.id).sort((a, b) => depth(b) - depth(a))[0];

    const started = performance.now();
    const layout = layoutPedigree(index, root, 10);
    expect(performance.now() - started).toBeLessThan(200);
    expect(layout.nodes.length).toBeGreaterThan(20);
    expect(layout.nodes.length).toBeLessThanOrEqual(1023);
    expect(layout.links.length).toBe(layout.nodes.length - 1);
    expect(overlaps(layout.nodes, CARD_HEIGHT)).toBe(false);
  });

  it('lays out descendants of a founder and caps very large charts', () => {
    const index = buildFamilyIndex(records.persons, records.relationships);
    const founder = records.persons[0].id;
    const started = performance.now();
    const layout = layoutDescendants(index, founder, 6);
    expect(performance.now() - started).toBeLessThan(300);
    expect(layout.nodes.length).toBeGreaterThan(5);
    expect(overlaps(layout.nodes, 84)).toBe(false);

    const capped = layoutDescendants(index, founder, 30, 50);
    expect(capped.truncated).toBe(true);
    expect(capped.nodes.length).toBeLessThanOrEqual(50);
  });

  it('finds siblings through shared parents', () => {
    const index = buildFamilyIndex(records.persons, records.relationships);
    const withSiblings = records.persons.find((p) => siblingsOf(index, p.id).length > 2);
    expect(withSiblings).toBeDefined();
  });
});
