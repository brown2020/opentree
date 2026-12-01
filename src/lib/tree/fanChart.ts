import { chartParents, type FamilyIndex } from './familyIndex';

/** One wedge of the fan. `id` is null for an ancestor the tree does not know yet. */
export interface FanWedge {
  id: string | null;
  /** Ahnentafel number: 1 = root, 2 = father, 3 = mother, 4 = father's father… */
  ahnentafel: number;
  generation: number;
  /** The known person whose parent this wedge is (for unknown wedges). */
  childId: string | null;
  startAngle: number;
  endAngle: number;
  innerRadius: number;
  outerRadius: number;
}

export interface FanLayout {
  wedges: FanWedge[];
  radius: number;
  /** Known ancestors per generation versus the 2^g possible. Generation 0 is the root. */
  completeness: { generation: number; known: number; possible: number }[];
}

/** Total sweep of the fan in radians (270°, open at the bottom). */
export const FAN_SWEEP = Math.PI * 1.5;
export const FAN_CENTER_RADIUS = 72;

/** Ring widths: inner generations are wide enough for names, outer ones get thinner. */
export function ringWidth(generation: number): number {
  if (generation <= 3) return 92;
  if (generation <= 5) return 82;
  return 64;
}

export function ringRadii(generation: number): [number, number] {
  if (generation === 0) return [0, FAN_CENTER_RADIUS];
  let inner = FAN_CENTER_RADIUS;
  for (let g = 1; g < generation; g++) inner += ringWidth(g);
  return [inner, inner + ringWidth(generation)];
}

/**
 * Ancestor fan chart in Ahnentafel order: generation g has 2^g slots, the
 * father of slot n is 2n and the mother 2n+1. Unknown parents of known people
 * get empty wedges so gaps in the research are visible at a glance. Pedigree
 * collapse (the same ancestor reached twice) is drawn in both places; loops
 * from bad data are cut.
 */
export function layoutFan(index: FamilyIndex, rootId: string, generations: number): FanLayout {
  const gens = Math.max(1, Math.min(generations, 10));
  const wedges: FanWedge[] = [];
  const completeness = Array.from({ length: gens }, (_, g) => ({ generation: g, known: 0, possible: 2 ** g }));
  if (!index.byId.has(rootId)) return { wedges, radius: 0, completeness: [] };

  const visit = (id: string | null, ahnentafel: number, generation: number, childId: string | null, line: Set<string>) => {
    const slots = 2 ** generation;
    const slot = ahnentafel - slots;
    const step = FAN_SWEEP / slots;
    const start = -FAN_SWEEP / 2 + slot * step;
    const [innerRadius, outerRadius] = ringRadii(generation);
    wedges.push({
      id,
      ahnentafel,
      generation,
      childId,
      startAngle: generation === 0 ? 0 : start,
      endAngle: generation === 0 ? Math.PI * 2 : start + step,
      innerRadius,
      outerRadius,
    });
    if (!id) return;
    completeness[generation].known++;
    if (generation >= gens - 1) return;
    const [father, mother] = chartParents(index, id);
    line.add(id);
    const safe = (p: string | null) => (p && !line.has(p) ? p : null);
    visit(safe(father), ahnentafel * 2, generation + 1, id, line);
    visit(safe(mother), ahnentafel * 2 + 1, generation + 1, id, line);
    line.delete(id);
  };

  visit(rootId, 1, 0, null, new Set());
  const [, radius] = ringRadii(gens - 1);
  return { wedges, radius, completeness };
}

function polar(r: number, angle: number): [number, number] {
  return [r * Math.sin(angle), -r * Math.cos(angle)];
}

const f = (n: number) => Math.round(n * 100) / 100;

/** SVG path for an annular sector; angles are clockwise from 12 o'clock. */
export function arcPath(innerRadius: number, outerRadius: number, startAngle: number, endAngle: number): string {
  if (endAngle - startAngle >= Math.PI * 2 - 1e-6) {
    const r = outerRadius;
    return `M0,${-r} A${r},${r} 0 1 1 0,${r} A${r},${r} 0 1 1 0,${-r} Z`;
  }
  const large = endAngle - startAngle > Math.PI ? 1 : 0;
  const [x0, y0] = polar(outerRadius, startAngle);
  const [x1, y1] = polar(outerRadius, endAngle);
  const [x2, y2] = polar(innerRadius, endAngle);
  const [x3, y3] = polar(innerRadius, startAngle);
  return [
    `M${f(x0)},${f(y0)}`,
    `A${outerRadius},${outerRadius} 0 ${large} 1 ${f(x1)},${f(y1)}`,
    `L${f(x2)},${f(y2)}`,
    `A${innerRadius},${innerRadius} 0 ${large} 0 ${f(x3)},${f(y3)}`,
    'Z',
  ].join(' ');
}

/** Center point and text rotation (degrees) for a wedge label, kept upright. */
export function wedgeLabelPlacement(w: FanWedge): { x: number; y: number; rotate: number; radial: boolean } {
  const mid = (w.startAngle + w.endAngle) / 2;
  const r = (w.innerRadius + w.outerRadius) / 2;
  const [x, y] = polar(r, mid);
  const arcLength = (w.endAngle - w.startAngle) * r;
  const radial = arcLength < w.outerRadius - w.innerRadius;
  let rotate = (mid * 180) / Math.PI;
  if (radial) {
    rotate -= 90;
    if (rotate < -90) rotate += 180;
    if (rotate > 90) rotate -= 180;
  } else if (rotate > 90 || rotate < -90) {
    rotate += 180;
  }
  return { x: f(x), y: f(y), rotate: f(rotate), radial };
}

/** Ancestry-style title for an Ahnentafel number relative to the root ("2nd great-grandmother"). */
export function ahnentafelTitle(ahnentafel: number, gender?: string): string {
  const generation = Math.floor(Math.log2(ahnentafel));
  if (generation === 0) return 'Home person';
  const female = ahnentafel % 2 === 1;
  const word = gender === 'female' || (gender !== 'male' && female) ? 'mother' : 'father';
  if (generation === 1) return word === 'mother' ? 'Mother' : 'Father';
  if (generation === 2) return `Grand${word}`;
  if (generation === 3) return `Great-grand${word}`;
  const n = generation - 2;
  const suffix = n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th';
  return `${n}${suffix} great-grand${word}`;
}
