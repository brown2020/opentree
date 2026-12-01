'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import type { Person } from '@/lib/types';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import { ancestralJourney, birthsByDecade, migrationRoutes, type Move } from '@/lib/tree/migrations';
import { generationName } from '@/components/tree/charts/FanChart';

interface PlacesTimeViewProps {
  persons: Person[];
  index: FamilyIndex;
  homeId: string | null;
  treeId: string;
  onShowInTree: (personId: string) => void;
}

const PALETTE = ['bg-emerald-500', 'bg-sky-500', 'bg-amber-500', 'bg-rose-500', 'bg-violet-500', 'bg-teal-500', 'bg-gray-400'];
const PALETTE_FILL = ['fill-emerald-500', 'fill-sky-500', 'fill-amber-500', 'fill-rose-500', 'fill-violet-500', 'fill-teal-500', 'fill-gray-400'];

const fullName = (p: Person | undefined) => (p ? `${p.firstName} ${p.lastName}`.trim() : 'Unknown');

/** Where the family came from and when: ancestral journey, migration routes, and births over time. */
export function PlacesTimeView({ persons, index, homeId, treeId, onShowInTree }: PlacesTimeViewProps) {
  const journey = useMemo(() => ancestralJourney(index, homeId, 9), [index, homeId]);
  const routes = useMemo(() => migrationRoutes(persons, index), [persons, index]);
  const decades = useMemo(() => birthsByDecade(persons), [persons]);
  const colorOf = useMemo(() => {
    const map = new Map(decades.series.map((s, i) => [s.country, i]));
    return (country: string) => map.get(country) ?? map.get('Other') ?? PALETTE.length - 1;
  }, [decades]);
  const home = homeId ? index.byId.get(homeId) : undefined;
  const crossings = useMemo(() => groupMoves(journey.moves), [journey.moves]);
  const countryRoutes = routes.filter((r) => r.scope === 'country').slice(0, 12);
  const regionRoutes = routes.filter((r) => r.scope === 'region').slice(0, 12);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
        {home && journey.generations.length > 1 && (
          <section className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800" aria-labelledby="journey-heading">
            <h2 id="journey-heading" className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              {home.firstName}’s ancestral journey
            </h2>
            <p className="mb-4 text-sm text-gray-500 dark:text-gray-400">Where each generation of direct ancestors was born.</p>
            <ol className="space-y-3">
              {journey.generations.map((g) => {
                const located = g.countries.reduce((n, c) => n + c.count, 0);
                return (
                  <li key={g.generation} className="grid grid-cols-[7.5rem_1fr] items-center gap-3 sm:grid-cols-[10rem_1fr_6rem]">
                    <div>
                      <div className="text-sm font-medium text-gray-900 dark:text-gray-100">{g.generation === 0 ? fullName(home) : generationName(g.generation)}</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">
                        {g.ancestors.length} of {2 ** g.generation} known
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="flex h-3 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700" aria-hidden="true">
                        {g.countries.map((c) => (
                          <span key={c.country} className={PALETTE[colorOf(c.country)]} style={{ width: `${(c.count / Math.max(1, g.ancestors.length)) * 100}%` }} />
                        ))}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-600 dark:text-gray-300">
                        {g.countries.slice(0, 5).map((c) => (
                          <span key={c.country} className="flex items-center gap-1">
                            <span className={`h-2 w-2 rounded-full ${PALETTE[colorOf(c.country)]}`} />
                            {c.country} <span className="text-gray-400">{c.count}</span>
                          </span>
                        ))}
                        {located < g.ancestors.length && <span className="text-gray-400">{g.ancestors.length - located} no birthplace</span>}
                      </div>
                    </div>
                    <div className="hidden text-right text-xs tabular-nums text-gray-500 sm:block dark:text-gray-400">
                      {g.firstYear !== null ? (g.firstYear === g.lastYear ? g.firstYear : `${g.firstYear}–${g.lastYear}`) : '—'}
                    </div>
                  </li>
                );
              })}
            </ol>
            {crossings.length > 0 && (
              <div className="mt-5 border-t border-gray-100 pt-4 dark:border-gray-700">
                <h3 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">Border crossings on the direct line</h3>
                <ul className="space-y-2">
                  {crossings.map((c) => (
                    <li key={`${c.from}-${c.to}`} className="text-sm text-gray-700 dark:text-gray-300">
                      <span className="font-medium">{c.from} → {c.to}</span>
                      <span className="text-gray-500 dark:text-gray-400"> · {c.moves.length} {c.moves.length === 1 ? 'line' : 'lines'}{c.range ? ` · children born ${c.range}` : ''}</span>
                      <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
                        {c.moves.slice(0, 6).map((m) => (
                          <Link key={`${m.parentId}-${m.childId}`} href={`/person/${m.parentId}?tree=${treeId}`} className="text-emerald-600 hover:underline dark:text-emerald-400">
                            {fullName(index.byId.get(m.parentId))}
                          </Link>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {decades.decades.length > 1 && (
          <section className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800" aria-labelledby="decades-heading">
            <h2 id="decades-heading" className="text-lg font-semibold text-gray-900 dark:text-gray-100">Births by decade</h2>
            <p className="mb-3 text-sm text-gray-500 dark:text-gray-400">Everyone in the tree with a birth year, colored by birth country.</p>
            <DecadeChart data={decades} />
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600 dark:text-gray-300">
              {decades.series.map((s, i) => (
                <span key={s.country} className="flex items-center gap-1.5">
                  <span className={`h-2.5 w-2.5 rounded-sm ${PALETTE[i]}`} />
                  {s.country}
                </span>
              ))}
            </div>
          </section>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          <RouteList title="Migrations between countries" help="A child born in a different country from a parent." routes={countryRoutes} index={index} onShowInTree={onShowInTree} />
          <RouteList title="Moves within a country" help="Between states, provinces, or counties." routes={regionRoutes} index={index} onShowInTree={onShowInTree} />
        </div>

        <p className="text-xs text-gray-500 dark:text-gray-400">
          Built from birthplaces in the tree. Places are grouped by the last parts of the place name, so consistent place names give the best results. Living people’s details are included only for the owner and editors.
        </p>
      </div>
    </div>
  );
}

function groupMoves(moves: Move[]) {
  const groups = new Map<string, { from: string; to: string; moves: Move[]; range: string }>();
  for (const m of moves) {
    const key = `${m.from}→${m.to}`;
    const g = groups.get(key) ?? { from: m.from, to: m.to, moves: [], range: '' };
    g.moves.push(m);
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    const years = g.moves.map((m) => m.year).filter((y): y is number => y !== null);
    if (years.length) {
      const lo = Math.min(...years);
      const hi = Math.max(...years);
      g.range = lo === hi ? String(lo) : `${lo}–${hi}`;
    }
  }
  return [...groups.values()].sort((a, b) => b.moves.length - a.moves.length);
}

function DecadeChart({ data }: { data: ReturnType<typeof birthsByDecade> }) {
  const width = 900;
  const height = 220;
  const pad = { left: 36, bottom: 24, top: 8 };
  const n = data.decades.length;
  const barW = (width - pad.left) / n;
  const y = (v: number) => ((height - pad.bottom - pad.top) * v) / Math.max(1, data.max);
  const labelEvery = Math.ceil(n / 12);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Stacked bar chart of births per decade by country">
      {[0, 0.5, 1].map((t) => (
        <g key={t}>
          <line x1={pad.left} x2={width} y1={height - pad.bottom - y(data.max * t)} y2={height - pad.bottom - y(data.max * t)} className="stroke-gray-100 dark:stroke-gray-700" />
          <text x={pad.left - 6} y={height - pad.bottom - y(data.max * t) + 4} textAnchor="end" className="fill-gray-400 text-[11px]">{Math.round(data.max * t)}</text>
        </g>
      ))}
      {data.decades.map((decade, i) => {
        let acc = 0;
        const total = data.series.reduce((s, x) => s + x.counts[i], 0);
        return (
          <g key={decade}>
            <title>{`${decade}s: ${total} births`}</title>
            {data.series.map((s, si) => {
              const v = s.counts[i];
              if (!v) return null;
              const h = y(v);
              const rect = (
                <rect key={s.country} x={pad.left + i * barW + 1} width={Math.max(1, barW - 2)} y={height - pad.bottom - y(acc) - h} height={h} className={PALETTE_FILL[si]} rx={1.5} />
              );
              acc += v;
              return rect;
            })}
            {i % labelEvery === 0 && (
              <text x={pad.left + i * barW + barW / 2} y={height - 6} textAnchor="middle" className="fill-gray-500 text-[11px] dark:fill-gray-400">{decade}s</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function RouteList({
  title, help, routes, index, onShowInTree,
}: {
  title: string;
  help: string;
  routes: ReturnType<typeof migrationRoutes>;
  index: FamilyIndex;
  onShowInTree: (id: string) => void;
}) {
  const max = routes[0]?.count ?? 1;
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800">
      <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">{title}</h2>
      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">{help}</p>
      {routes.length === 0 ? (
        <p className="text-sm italic text-gray-400">None found yet.</p>
      ) : (
        <ul className="space-y-2.5">
          {routes.map((r) => (
            <li key={`${r.from}→${r.to}`}>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0 truncate text-gray-800 dark:text-gray-200" title={`${r.from} → ${r.to}`}>
                  {r.from} <span className="text-gray-400">→</span> {r.to}
                </span>
                <span className="shrink-0 tabular-nums text-xs text-gray-500 dark:text-gray-400">
                  {r.count}{r.firstYear !== null ? ` · ${r.firstYear === r.lastYear ? r.firstYear : `${r.firstYear}–${r.lastYear}`}` : ''}
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
                <div className="h-full rounded-full bg-sky-500" style={{ width: `${(r.count / max) * 100}%` }} />
              </div>
              <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs">
                {r.exampleChildIds.map((id) => (
                  <button key={id} type="button" onClick={() => onShowInTree(id)} className="text-emerald-600 hover:underline dark:text-emerald-400">
                    {fullName(index.byId.get(id))}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
