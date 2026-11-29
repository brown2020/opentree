'use client';

import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { select } from 'd3-selection';
import { zoom as d3Zoom, zoomIdentity, type ZoomBehavior } from 'd3-zoom';
import 'd3-transition';
import type { ChartLayout, ChartNode } from '@/lib/tree/chartLayouts';

interface ChartCanvasProps {
  layout: ChartLayout;
  cardWidth: number;
  cardHeight: number;
  /** Node to bring into view when it or the layout changes. */
  focusId: string | null;
  /** Where the focus node sits in the viewport. */
  anchor: 'left' | 'top';
  renderNode: (node: ChartNode) => ReactNode;
  ariaLabel: string;
}

/**
 * Zoomable, pannable SVG for large charts. d3-zoom writes the transform
 * straight to the DOM, so panning a chart with ~1,000 cards never re-renders
 * React.
 */
export function ChartCanvas({
  layout,
  cardWidth,
  cardHeight,
  focusId,
  anchor,
  renderNode,
  ariaLabel,
}: ChartCanvasProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const groupRef = useRef<SVGGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const svg = select(svgEl);
    const behavior = d3Zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.05, 2.5])
      .on('zoom', (event) => {
        groupRef.current?.setAttribute('transform', event.transform.toString());
      });
    zoomRef.current = behavior;
    svg.call(behavior).on('dblclick.zoom', null);
    return () => {
      svg.on('.zoom', null);
      zoomRef.current = null;
    };
  }, []);

  const centerOn = useCallback(
    (id: string | null, duration = 450) => {
      const svgEl = svgRef.current;
      const behavior = zoomRef.current;
      if (!svgEl || !behavior) return;
      const node = layout.nodes.find((n) => n.id === id) ?? layout.nodes[0];
      if (!node) return;
      const { width, height } = svgEl.getBoundingClientRect();
      const k = 0.9;
      const tx = anchor === 'left' ? 40 - node.x * k : width / 2 - (node.x + cardWidth / 2) * k;
      const ty = anchor === 'top' ? 40 - node.y * k : height / 2 - (node.y + cardHeight / 2) * k;
      select(svgEl).transition().duration(duration).call(behavior.transform, zoomIdentity.translate(tx, ty).scale(k));
    },
    [layout, anchor, cardWidth, cardHeight]
  );

  const fitAll = useCallback(() => {
    const svgEl = svgRef.current;
    const behavior = zoomRef.current;
    if (!svgEl || !behavior || layout.nodes.length === 0) return;
    const { width, height } = svgEl.getBoundingClientRect();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of layout.nodes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + cardWidth);
      maxY = Math.max(maxY, n.y + cardHeight);
    }
    const k = Math.max(0.05, Math.min(1.2, (width - 60) / (maxX - minX), (height - 60) / (maxY - minY)));
    const tx = width / 2 - ((minX + maxX) / 2) * k;
    const ty = height / 2 - ((minY + maxY) / 2) * k;
    select(svgEl).transition().duration(450).call(behavior.transform, zoomIdentity.translate(tx, ty).scale(k));
  }, [layout, cardWidth, cardHeight]);

  const zoomBy = useCallback((factor: number) => {
    const svgEl = svgRef.current;
    const behavior = zoomRef.current;
    if (svgEl && behavior) select(svgEl).transition().duration(250).call(behavior.scaleBy, factor);
  }, []);

  useEffect(() => {
    centerOn(focusId, 0);
  }, [centerOn, focusId]);

  const buttonClass =
    'flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 shadow-sm hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700';

  return (
    <div className="relative h-full w-full overflow-hidden">
      <svg
        ref={svgRef}
        className="h-full w-full cursor-grab touch-none select-none active:cursor-grabbing"
        role="img"
        aria-label={ariaLabel}
      >
        <g ref={groupRef}>
          <g className="stroke-gray-300 dark:stroke-gray-600" fill="none" strokeWidth={1.5}>
            {layout.links.map((link, i) => (
              <path key={i} d={link.d} strokeDasharray={link.dashed ? '5,4' : undefined} />
            ))}
          </g>
          {layout.nodes.map((node) => (
            <g key={`${node.id}-${node.generation}-${node.x}-${node.y}`} transform={`translate(${node.x},${node.y})`}>
              {renderNode(node)}
            </g>
          ))}
        </g>
      </svg>
      <div className="absolute bottom-4 right-4 flex flex-col gap-2">
        <button type="button" className={buttonClass} onClick={() => zoomBy(1.4)} aria-label="Zoom in" title="Zoom in">+</button>
        <button type="button" className={buttonClass} onClick={() => zoomBy(1 / 1.4)} aria-label="Zoom out" title="Zoom out">−</button>
        <button type="button" className={buttonClass} onClick={fitAll} aria-label="Fit chart" title="Fit whole chart">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4" />
          </svg>
        </button>
        <button type="button" className={buttonClass} onClick={() => centerOn(focusId)} aria-label="Center on focus person" title="Center on focus person">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="3" strokeWidth={2} />
            <path strokeLinecap="round" strokeWidth={2} d="M12 2v4M12 18v4M2 12h4M18 12h4" />
          </svg>
        </button>
      </div>
    </div>
  );
}
