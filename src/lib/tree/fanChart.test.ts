import { describe, expect, it } from 'vitest';
import { parseGedcomDocument } from '@/lib/gedcom/parser';
import { buildImportPlan } from '@/lib/gedcom/importPlan';
import { planToRecords } from '@/lib/gedcom/testRecords';
import { generateSyntheticGedcom } from '@/lib/gedcom/synthetic';
import { buildFamilyIndex } from './familyIndex';
import { FAN_SWEEP, ahnentafelTitle, arcPath, fitFan, layoutFan, ringRadii, wedgeLabelPlacement } from './fanChart';

const indi = (id: string, sex: string) => `0 @${id}@ INDI\n1 NAME ${id} /X/\n1 SEX ${sex}`;
const GED = [
  indi('Me', 'M'), indi('Dad', 'M'), indi('Mom', 'F'), indi('GF', 'M'),
  '0 @F1@ FAM\n1 HUSB @Dad@\n1 WIFE @Mom@\n1 CHIL @Me@',
  '0 @F2@ FAM\n1 HUSB @GF@\n1 CHIL @Dad@',
  '0 TRLR',
].join('\n');

function index(text: string) {
  const { persons, relationships } = planToRecords(buildImportPlan(parseGedcomDocument(text)));
  return buildFamilyIndex(persons, relationships);
}

describe('layoutFan', () => {
  it('places ancestors in Ahnentafel slots with empty wedges for unknown parents', () => {
    const fan = layoutFan(index(GED), 'Me', 3);
    const byN = new Map(fan.wedges.map((w) => [w.ahnentafel, w]));
    expect(byN.get(1)?.id).toBe('Me');
    expect(byN.get(2)?.id).toBe('Dad');
    expect(byN.get(3)?.id).toBe('Mom');
    expect(byN.get(4)?.id).toBe('GF');
    // Dad's mother and both of Mom's parents are unknown.
    expect(byN.get(5)).toMatchObject({ id: null, childId: 'Dad' });
    expect(byN.get(6)).toMatchObject({ id: null, childId: 'Mom' });
    expect(byN.get(7)).toMatchObject({ id: null, childId: 'Mom' });
    // Unknown ancestors do not get wedges for their own parents.
    expect(fan.wedges).toHaveLength(7);
    expect(fan.completeness.map((c) => [c.known, c.possible])).toEqual([[1, 1], [2, 2], [1, 4]]);
  });

  it('fills the whole sweep, father before mother, with more room for the better-known side', () => {
    const fan = layoutFan(index(GED), 'Me', 3);
    const dad = fan.wedges.find((w) => w.ahnentafel === 2)!;
    const mom = fan.wedges.find((w) => w.ahnentafel === 3)!;
    expect(dad.startAngle).toBeCloseTo(-FAN_SWEEP / 2);
    expect(dad.endAngle).toBeCloseTo(mom.startAngle);
    expect(mom.endAngle).toBeCloseTo(FAN_SWEEP / 2);
    expect(dad.endAngle - dad.startAngle).toBeGreaterThan(mom.endAngle - mom.startAngle);
    expect(mom.endAngle - mom.startAngle).toBeGreaterThan(FAN_SWEEP / 3);
    expect([dad.innerRadius, dad.outerRadius]).toEqual(ringRadii(1));
  });

  it('fits the drawn rings even when the generation limit is much higher', () => {
    const fan = layoutFan(index(GED), 'Me', 19);
    expect(fan.radius).toBe(ringRadii(3)[1]);
    expect(fan.truncated).toBe(false);
    for (const [width, height] of [[320, 640], [390, 844], [1440, 900], [844, 390], [960, 600]]) {
      const { x, y, k } = fitFan(width, height, fan.radius);
      expect(x).toBe(width / 2);
      expect(x - fan.radius * k).toBeGreaterThanOrEqual(15);
      expect(y - fan.radius * k).toBeGreaterThanOrEqual(75);
      const bottom = Math.max(135, -Math.cos(FAN_SWEEP / 2) * fan.radius);
      expect(y + bottom * k).toBeLessThanOrEqual(height - (width < 980 ? 127 : 103));
    }
  });

  it('allows deep sparse lines and bounds repeated ancestors at complete rings', () => {
    const people = Array.from({ length: 19 }, (_, i) => [indi(`P${i}`, 'M'), indi(`M${i}`, 'F')]).flat();
    const tree = index([...people, '0 TRLR'].join('\n'));
    for (let i = 1; i < 19; i++) {
      tree.parents.set(`P${i - 1}`, [{ id: `P${i}`, pedigree: 'birth' }]);
    }
    const line = layoutFan(tree, 'P0', 19);
    expect(line.wedges).toHaveLength(37);
    expect(line.completeness[18].known).toBe(1);
    const deepest = line.wedges.find((w) => w.ahnentafel === 2 ** 18)!;
    expect((deepest.endAngle - deepest.startAngle) * deepest.innerRadius).toBeGreaterThan(20);
    expect(line.truncated).toBe(false);
    for (let i = 1; i < 19; i++) {
      const parents = tree.parents.get(`P${i - 1}`)!;
      parents.push({ id: `M${i}`, pedigree: 'birth' });
      tree.parents.set(`M${i - 1}`, parents);
    }
    const dense = layoutFan(tree, 'P0', 19);
    expect(dense.truncated).toBe(true);
    expect(dense.wedges.length).toBeLessThan(10000);
    expect(dense.completeness.every(({ known, possible }) => known === possible)).toBe(true);
  });

  it('cuts loops in bad data and stays fast on a 3,000-person tree', () => {
    const loop = [indi('A', 'M'), indi('B', 'M'), '0 @F1@ FAM\n1 HUSB @B@\n1 CHIL @A@', '0 @F2@ FAM\n1 HUSB @A@\n1 CHIL @B@', '0 TRLR'].join('\n');
    expect(layoutFan(index(loop), 'A', 6).wedges.filter((w) => w.id).length).toBe(2);

    const { text } = generateSyntheticGedcom({ people: 3050, seed: 7 });
    const big = index(text);
    const root = [...big.byId.keys()].find((id) => (big.parents.get(id)?.length ?? 0) === 2)!;
    const t0 = performance.now();
    const fan = layoutFan(big, root, 8);
    expect(performance.now() - t0).toBeLessThan(200);
    expect(fan.wedges.length).toBeLessThanOrEqual(2 ** 8 - 1);
  });
});

describe('fan chart geometry and titles', () => {
  it('draws closed annular sectors and full circles', () => {
    expect(arcPath(0, 72, 0, Math.PI * 2)).toMatch(/^M0,-72 A72,72/);
    const d = arcPath(72, 164, -Math.PI / 2, 0);
    expect(d.startsWith('M-164,0')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
  });

  it('keeps labels upright', () => {
    for (const angle of [-2, -1, 0, 1, 2]) {
      const p = wedgeLabelPlacement({ id: 'x', ahnentafel: 2, generation: 1, childId: null, startAngle: angle - 0.1, endAngle: angle + 0.1, innerRadius: 72, outerRadius: 164 });
      expect(Math.abs(p.rotate)).toBeLessThanOrEqual(90);
    }
  });

  it('names Ahnentafel positions', () => {
    expect(ahnentafelTitle(1)).toBe('Home person');
    expect(ahnentafelTitle(2)).toBe('Father');
    expect(ahnentafelTitle(7)).toBe('Grandmother');
    expect(ahnentafelTitle(8)).toBe('Great-grandfather');
    expect(ahnentafelTitle(17)).toBe('2nd great-grandmother');
    expect(ahnentafelTitle(2 ** 12)).toBe('10th great-grandfather');
  });
});
