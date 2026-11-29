import { describe, expect, it } from 'vitest';
import { generateSyntheticGedcom } from './synthetic';
import { parseGedcomDocument } from './parser';
import { buildImportPlan, suggestHomePerson } from './importPlan';

const CURRENT_YEAR = 2026;

describe('synthetic Ancestry-sized GEDCOM import', () => {
  const synthetic = generateSyntheticGedcom({
    people: 3050,
    seed: 42,
    currentYear: CURRENT_YEAR,
    lineEnding: '\r\n',
    bom: true,
  });

  it('generates a realistic tree of at least 3,000 people', () => {
    expect(synthetic.individuals).toBeGreaterThanOrEqual(3000);
    expect(synthetic.families).toBeGreaterThan(900);
    expect(synthetic.stepLinks).toBeGreaterThan(0);
    expect(synthetic.adoptedLinks).toBeGreaterThan(0);
    expect(synthetic.multiSpousePeople).toBeGreaterThan(0);
    expect(synthetic.expectedLiving).toBeGreaterThan(0);
  });

  it('is deterministic for a given seed', () => {
    const again = generateSyntheticGedcom({ people: 3050, seed: 42, currentYear: CURRENT_YEAR, lineEnding: '\r\n', bom: true });
    expect(again.text).toBe(synthetic.text);
  });

  it('parses every record quickly and without warnings', () => {
    const started = performance.now();
    const doc = parseGedcomDocument(synthetic.text);
    const elapsed = performance.now() - started;

    expect(doc.warnings).toEqual([]);
    expect(doc.individuals).toHaveLength(synthetic.individuals);
    expect(doc.families).toHaveLength(synthetic.families);
    expect(doc.sources).toHaveLength(synthetic.sources);
    expect(doc.header.treeName).toBe('Synthetic Brown Family Tree');
    expect(doc.customTags._APID).toBeGreaterThan(1000);
    expect(doc.customTags._FREL).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(5000);
  });

  it('plans an import that keeps people, links, sources, and privacy intact', () => {
    const doc = parseGedcomDocument(synthetic.text);
    const plan = buildImportPlan(doc, new Date(CURRENT_YEAR, 10, 29));
    const keys = new Set(plan.persons.map((p) => p.key));

    expect(plan.persons).toHaveLength(synthetic.individuals);
    expect(plan.stats.living).toBe(synthetic.expectedLiving);
    expect(plan.sources).toHaveLength(synthetic.sources);

    for (const rel of plan.relationships) {
      expect(keys.has(rel.person1Key)).toBe(true);
      expect(keys.has(rel.person2Key)).toBe(true);
      expect(rel.person1Key).not.toBe(rel.person2Key);
    }
    expect(plan.stats.spouseLinks).toBe(synthetic.families);
    expect(plan.stats.nonBirthParentLinks).toBe(synthetic.stepLinks + synthetic.adoptedLinks);
    expect(plan.stats.approximateDates).toBeGreaterThan(100);
    expect(plan.stats.dateRanges).toBeGreaterThan(50);
    expect(plan.stats.alternateNames).toBeGreaterThan(100);
    expect(plan.stats.mediaLinks).toBeGreaterThan(50);

    // Every person fits the field limits Firestore rules enforce.
    for (const p of plan.persons) {
      expect(p.firstName.length).toBeGreaterThan(0);
      expect(p.lastName.length).toBeGreaterThan(0);
      expect(p.places.length).toBeLessThanOrEqual(50);
      expect(JSON.stringify(p.genealogy).length).toBeLessThan(700_000);
    }

    // People with multiple spouses keep every marriage.
    const spouseCount = new Map<string, number>();
    for (const rel of plan.relationships.filter((r) => r.type === 'spouse')) {
      for (const k of [rel.person1Key, rel.person2Key]) spouseCount.set(k, (spouseCount.get(k) ?? 0) + 1);
    }
    expect([...spouseCount.values()].filter((n) => n > 1).length).toBeGreaterThanOrEqual(synthetic.multiSpousePeople);
  });

  it('suggests a home person with deep ancestry for the initial charts', () => {
    const plan = buildImportPlan(parseGedcomDocument(synthetic.text), new Date(CURRENT_YEAR, 10, 29));
    const home = suggestHomePerson(plan)!;
    const parents = new Map<string, string[]>();
    for (const r of plan.relationships) {
      if (r.type === 'parent-child') parents.set(r.person2Key, [...(parents.get(r.person2Key) ?? []), r.person1Key]);
    }
    const depth = (k: string): number => 1 + Math.max(0, ...(parents.get(k) ?? []).map(depth));
    expect(depth(home)).toBeGreaterThanOrEqual(8);
  });
});
