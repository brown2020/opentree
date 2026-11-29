import { chartParents, type FamilyIndex } from './familyIndex';

export const CARD_WIDTH = 220;
export const CARD_HEIGHT = 64;

export interface ChartNode {
  id: string;
  x: number;
  y: number;
  generation: number;
  /** Spouse names shown on descendant cards. */
  spouseIds?: string[];
  /** True when the person has ancestors / descendants beyond the chart edge. */
  hasMore?: boolean;
}

export interface ChartLink {
  d: string;
  dashed?: boolean;
}

export interface ChartLayout {
  nodes: ChartNode[];
  links: ChartLink[];
  width: number;
  height: number;
}

const PEDIGREE_GAP_X = 70;
const PEDIGREE_GAP_Y = 14;

/**
 * Horizontal pedigree (ancestor) chart: root on the left, each generation in
 * a column to the right, father above mother. Ancestors at the edge of the
 * chart (or of the known tree) are stacked in order and every person is
 * centered between their parents, so sparse ancestries stay compact and
 * subtrees never overlap. Cost is bounded by the number of ancestors shown.
 */
export function layoutPedigree(index: FamilyIndex, rootId: string, generations: number): ChartLayout {
  if (!index.byId.has(rootId)) return { nodes: [], links: [], width: 0, height: 0 };
  const slotHeight = CARD_HEIGHT + PEDIGREE_GAP_Y;
  const nodes: ChartNode[] = [];
  const links: ChartLink[] = [];
  const onPath = new Set<string>();
  let nextLeaf = 0;

  const place = (id: string, gen: number): ChartNode => {
    const x = gen * (CARD_WIDTH + PEDIGREE_GAP_X);
    const [father, mother] = chartParents(index, id);
    const node: ChartNode = { id, x, y: 0, generation: gen };
    nodes.push(node);
    const parentNodes: ChartNode[] = [];
    if (gen < generations - 1) {
      onPath.add(id);
      for (const parent of [father, mother]) {
        // Bad data can contain loops; never revisit someone on the current line.
        if (parent && !onPath.has(parent)) parentNodes.push(place(parent, gen + 1));
      }
      onPath.delete(id);
    } else {
      node.hasMore = !!(father || mother);
    }
    if (parentNodes.length === 0) {
      node.y = nextLeaf * slotHeight;
      nextLeaf++;
    } else {
      node.y = parentNodes.reduce((sum, p) => sum + p.y, 0) / parentNodes.length;
    }
    for (const parentNode of parentNodes) {
      const fromX = x + CARD_WIDTH;
      const fromY = node.y + CARD_HEIGHT / 2;
      const toY = parentNode.y + CARD_HEIGHT / 2;
      const midX = fromX + PEDIGREE_GAP_X / 2;
      links.push({ d: `M${fromX},${fromY} H${midX} V${toY} H${parentNode.x}` });
    }
    return node;
  };

  place(rootId, 0);
  const maxGen = nodes.reduce((m, n) => Math.max(m, n.generation), 0);
  return {
    nodes,
    links,
    width: (maxGen + 1) * (CARD_WIDTH + PEDIGREE_GAP_X),
    height: Math.max(1, nextLeaf) * slotHeight,
  };
}

const DESC_GAP_X = 24;
const DESC_GAP_Y = 70;
export const DESC_CARD_HEIGHT = 84;

/**
 * Top-down descendant chart. Each card shows the person and their spouses;
 * children sit under their parent, and every subtree gets the width it needs
 * (a simple tidy-tree pass), so cards never overlap.
 */
export function layoutDescendants(
  index: FamilyIndex,
  rootId: string,
  generations: number,
  maxNodes = 2000
): ChartLayout & { truncated: boolean } {
  if (!index.byId.has(rootId)) return { nodes: [], links: [], width: 0, height: 0, truncated: false };
  const nodes: ChartNode[] = [];
  const links: ChartLink[] = [];
  const seen = new Set<string>();
  let truncated = false;

  interface TreeItem { id: string; gen: number; kids: TreeItem[]; width: number; hasMore: boolean }

  const build = (id: string, gen: number): TreeItem => {
    seen.add(id);
    const item: TreeItem = { id, gen, kids: [], width: CARD_WIDTH, hasMore: false };
    const children = index.children.get(id) ?? [];
    if (gen < generations - 1) {
      for (const child of children) {
        if (seen.has(child)) continue;
        if (seen.size >= maxNodes) { truncated = true; break; }
        item.kids.push(build(child, gen + 1));
      }
    } else {
      item.hasMore = children.length > 0;
    }
    const kidsWidth = item.kids.reduce((sum, k) => sum + k.width, 0) + DESC_GAP_X * Math.max(0, item.kids.length - 1);
    item.width = Math.max(CARD_WIDTH, kidsWidth);
    return item;
  };

  const root = build(rootId, 0);

  const assign = (item: TreeItem, left: number) => {
    const x = left + item.width / 2 - CARD_WIDTH / 2;
    const y = item.gen * (DESC_CARD_HEIGHT + DESC_GAP_Y);
    nodes.push({ id: item.id, x, y, generation: item.gen, spouseIds: index.spouses.get(item.id) ?? [], hasMore: item.hasMore });
    const kidsWidth = item.kids.reduce((sum, k) => sum + k.width, 0) + DESC_GAP_X * Math.max(0, item.kids.length - 1);
    let cursor = left + (item.width - kidsWidth) / 2;
    const busY = y + DESC_CARD_HEIGHT + DESC_GAP_Y / 2;
    for (const kid of item.kids) {
      const kidX = cursor + kid.width / 2;
      links.push({
        d: `M${x + CARD_WIDTH / 2},${y + DESC_CARD_HEIGHT} V${busY} H${kidX} V${busY + DESC_GAP_Y / 2}`,
      });
      assign(kid, cursor);
      cursor += kid.width + DESC_GAP_X;
    }
  };
  assign(root, 0);

  const maxGen = nodes.reduce((m, n) => Math.max(m, n.generation), 0);
  return {
    nodes,
    links,
    width: root.width,
    height: (maxGen + 1) * (DESC_CARD_HEIGHT + DESC_GAP_Y),
    truncated,
  };
}
