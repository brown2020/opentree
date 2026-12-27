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
  truncated: boolean;
  /** Known ancestors per generation versus the 2^g possible. Generation 0 is the root. */
  completeness: { generation: number; known: number; possible: number }[];
}

/** The outer branches dip 14° below horizontal, leaving the portrait open below. */
export const FAN_SWEEP = Math.PI * 208 / 180;
export const FAN_CENTER_RADIUS = 112;
export const MAX_FAN_GENERATIONS = 19;
// Pedigree collapse can produce exponentially many paths even in a small tree.
const MAX_WEDGES = 8191;

/** Ring widths: inner generations are wide enough for names, outer ones get thinner. */
export function ringWidth(generation: number): number {
  return generation <= 2 ? 116 : 92;
}

export function ringRadii(generation: number): [number, number] {
  if (generation === 0) return [0, FAN_CENTER_RADIUS];
  let inner = FAN_CENTER_RADIUS;
  for (let g = 1; g < generation; g++) inner += ringWidth(g);
  return [inner, inner + ringWidth(generation)];
}

/** Smallest part of a wedge that either parent may get, by generation. The first rings stay close to even. */
const MIN_SHARE = [0, 0.34, 0.26, 0.2];
const minShare = (generation: number) => MIN_SHARE[generation] ?? 0.14;

/**
 * Give each branch room according to how much of it is known. Splitting every
 * ring evenly halves a line's width per generation, so a well-researched line
 * would shrink to a hair while empty branches take up most of the chart.
 */
function spreadAngles(wedges: FanWedge[]) {
  const byNumber = new Map(wedges.map((w) => [w.ahnentafel, w]));
  const weight = new Map<number, number>();
  for (let i = wedges.length - 1; i >= 0; i--) {
    const w = wedges[i];
    const above = (weight.get(w.ahnentafel * 2) ?? 0) + (weight.get(w.ahnentafel * 2 + 1) ?? 0);
    weight.set(w.ahnentafel, w.id ? Math.max(1, above) : 0.3);
  }
  for (const w of wedges) {
    const father = byNumber.get(w.ahnentafel * 2);
    const mother = byNumber.get(w.ahnentafel * 2 + 1);
    if (!father || !mother) continue;
    const [from, to] = w.generation === 0 ? [-FAN_SWEEP / 2, FAN_SWEEP / 2] : [w.startAngle, w.endAngle];
    const min = minShare(father.generation);
    const share = weight.get(father.ahnentafel)! / (weight.get(father.ahnentafel)! + weight.get(mother.ahnentafel)!);
    const middle = from + (to - from) * (min + share * (1 - 2 * min));
    father.startAngle = from;
    father.endAngle = mother.startAngle = middle;
    mother.endAngle = to;
  }
}

/**
 * Ancestor fan chart in Ahnentafel order: the father of slot n is 2n and the
 * mother 2n+1. Unknown parents of known people
 * get empty wedges so gaps in the research are visible at a glance. Pedigree
 * collapse (the same ancestor reached twice) is drawn in both places; loops
 * from bad data are cut.
 */
export function layoutFan(index: FamilyIndex, rootId: string, generations: number): FanLayout {
  const gens = Math.max(1, Math.min(generations, MAX_FAN_GENERATIONS));
  const wedges: FanWedge[] = [];
  const completeness = Array.from({ length: gens }, (_, g) => ({ generation: g, known: 0, possible: 2 ** g }));
  if (!index.byId.has(rootId)) return { wedges, radius: 0, completeness: [], truncated: false };

  const visit = (id: string | null, ahnentafel: number, generation: number, childId: string | null) => {
    const [innerRadius, outerRadius] = ringRadii(generation);
    wedges.push({
      id,
      ahnentafel,
      generation,
      childId,
      startAngle: 0,
      endAngle: Math.PI * 2,
      innerRadius,
      outerRadius,
    });
    if (id) completeness[generation].known++;
  };

  // Expand whole rings only. A depth-first cutoff would hide one side of the family.
  visit(rootId, 1, 0, null);
  const ancestors = new Map<number, string>();
  let start = 0;
  let truncated = false;
  for (let g = 1; g < gens; g++) {
    const count = completeness[g - 1].known;
    if (!count) break;
    const end = wedges.length;
    if (end + count * 2 > MAX_WEDGES) {
      truncated = true;
      completeness.length = g;
      break;
    }
    for (let i = start; i < end; i++) {
      const { id, ahnentafel } = wedges[i];
      if (!id) continue;
      ancestors.set(ahnentafel, id);
      chartParents(index, id).forEach((parent, side) => {
        for (let n = ahnentafel; parent && n; n >>= 1) {
          if (ancestors.get(n) === parent) parent = null;
        }
        visit(parent, ahnentafel * 2 + side, g, id);
      });
    }
    start = end;
  }
  spreadAngles(wedges);
  return { wedges, radius: wedges[wedges.length - 1].outerRadius, completeness, truncated };
}

/** Reserve space for the floating controls, including the two rows on mobile. */
export function fitFan(width: number, height: number, radius: number) {
  const top = height < 500 ? 76 : 100;
  const bottom = width < 980 ? 128 : 104;
  const available = Math.max(1, height - top - bottom);
  const below = Math.max(135, -radius * Math.cos(FAN_SWEEP / 2));
  const k = Math.max(0.02, Math.min(2, (width - 32) / (2 * radius), available / (radius + below)));
  return { x: width / 2, y: top + (available + k * (radius - below)) / 2, k };
}

function polar(r: number, angle: number): [number, number] {
  return [r * Math.sin(angle), -r * Math.cos(angle)];
}

const f = (n: number) => Math.round(n * 10000) / 10000;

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
