'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { Person, Relationship } from '@/lib/types';
import { chartParents, type FamilyIndex } from '@/lib/tree/familyIndex';
import { checkTree, ISSUE_LABELS, type IssueKind, type TreeIssue } from '@/lib/tree/treeChecker';
import { HINT_LABELS, issueKey, researchHints, treeHealth, type ResearchHint } from '@/lib/tree/researchHub';
import { useDismissedSuggestions } from '@/lib/hooks/useDismissedSuggestions';

interface ResearchHubViewProps {
  persons: Person[];
  relationships: Relationship[];
  index: FamilyIndex;
  treeId: string;
  homeId: string | null;
  getLifespanLabel: (person: Person) => string;
  onShowInTree: (personId: string) => void;
}

type Section = 'overview' | 'hints' | 'problems' | 'duplicates';
const PAGE = 100;

const fullName = (p: Person | undefined) => (p ? `${p.firstName} ${p.lastName}`.trim() : 'Unknown');

/**
 * Data-quality and research dashboard. Everything here is a suggestion:
 * nothing is changed, merged, or deleted automatically, and "not a problem"
 * only hides a suggestion in this browser.
 */
export function ResearchHubView({ persons, relationships, index, treeId, homeId, getLifespanLabel, onShowInTree }: ResearchHubViewProps) {
  const [section, setSection] = useState<Section>('overview');
  const [showDismissed, setShowDismissed] = useState(false);
  const { dismissed, dismiss, restore, restoreAll } = useDismissedSuggestions(treeId);

  const issues = useMemo(() => checkTree(persons, relationships), [persons, relationships]);
  const health = useMemo(() => treeHealth(persons, index, homeId), [persons, index, homeId]);
  const hints = useMemo(() => researchHints(index, homeId), [index, homeId]);

  const visible = (key: string) => showDismissed || !dismissed.has(key);
  const problems = issues.filter((i) => i.kind !== 'possible-duplicate');
  const duplicates = issues.filter((i) => i.kind === 'possible-duplicate');
  const openProblems = problems.filter((i) => !dismissed.has(issueKey(i)));
  const openDuplicates = duplicates.filter((i) => !dismissed.has(issueKey(i)));
  const hintKey = (h: ResearchHint) => `hint:${h.personId}`;
  const openHints = hints.filter((h) => !dismissed.has(hintKey(h)));
  const home = homeId ? index.byId.get(homeId) : undefined;

  const tabs: { key: Section; label: string; count?: number }[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'hints', label: 'Research hints', count: openHints.length },
    { key: 'problems', label: 'Date problems', count: openProblems.length },
    { key: 'duplicates', label: 'Possible duplicates', count: openDuplicates.length },
  ];

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 px-4 py-2 dark:border-gray-700">
        <nav className="flex flex-wrap gap-1" aria-label="Research hub sections">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setSection(t.key)}
              aria-current={section === t.key ? 'page' : undefined}
              className={`rounded-full px-3 py-1 text-sm transition-colors ${
                section === t.key
                  ? 'bg-emerald-600 text-white'
                  : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700'
              }`}
            >
              {t.label}
              {t.count !== undefined && (
                <span className={`ml-1.5 tabular-nums ${section === t.key ? 'text-emerald-100' : 'text-gray-400'}`}>{t.count.toLocaleString()}</span>
              )}
            </button>
          ))}
        </nav>
        {section !== 'overview' && dismissed.size > 0 && (
          <label className="ml-auto flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            <input type="checkbox" checked={showDismissed} onChange={(e) => setShowDismissed(e.target.checked)} className="rounded border-gray-300 text-emerald-600 focus:ring-emerald-500" />
            Show {dismissed.size} dismissed
            <button type="button" onClick={restoreAll} className="text-emerald-600 hover:underline dark:text-emerald-400">Restore all</button>
          </label>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {section === 'overview' && (
          <Overview
            health={health}
            homeName={home ? fullName(home) : null}
            counts={{ hints: openHints.length, problems: openProblems.length, duplicates: openDuplicates.length, isolated: health.isolatedIds.length }}
            onOpen={setSection}
          />
        )}
        {section === 'hints' && (
          <HintList
            hints={hints.filter((h) => visible(hintKey(h)))}
            index={index}
            treeId={treeId}
            homeName={home ? fullName(home) : null}
            getLifespanLabel={getLifespanLabel}
            onShowInTree={onShowInTree}
            isDismissed={(h) => dismissed.has(hintKey(h))}
            onToggle={(h) => (dismissed.has(hintKey(h)) ? restore(hintKey(h)) : dismiss(hintKey(h)))}
          />
        )}
        {section === 'problems' && (
          <ProblemList
            issues={problems.filter((i) => visible(issueKey(i)))}
            index={index}
            treeId={treeId}
            isDismissed={(i) => dismissed.has(issueKey(i))}
            onToggle={(i) => (dismissed.has(issueKey(i)) ? restore(issueKey(i)) : dismiss(issueKey(i)))}
          />
        )}
        {section === 'duplicates' && (
          <DuplicateList
            issues={duplicates.filter((i) => visible(issueKey(i)))}
            index={index}
            treeId={treeId}
            getLifespanLabel={getLifespanLabel}
            isDismissed={(i) => dismissed.has(issueKey(i))}
            onToggle={(i) => (dismissed.has(issueKey(i)) ? restore(issueKey(i)) : dismiss(issueKey(i)))}
          />
        )}
      </div>
    </div>
  );
}

function ScoreRing({ score }: { score: number }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const tone = score >= 75 ? 'stroke-emerald-500' : score >= 50 ? 'stroke-amber-500' : 'stroke-rose-500';
  return (
    <svg viewBox="0 0 100 100" className="h-28 w-28 shrink-0" role="img" aria-label={`Tree health ${score} out of 100`}>
      <circle cx="50" cy="50" r={r} className="fill-none stroke-gray-100 dark:stroke-gray-700" strokeWidth="9" />
      <circle cx="50" cy="50" r={r} className={`fill-none ${tone}`} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(score / 100) * c} ${c}`} transform="rotate(-90 50 50)" />
      <text x="50" y="49" textAnchor="middle" className="fill-gray-900 text-[24px] font-bold dark:fill-gray-100">{score}</text>
      <text x="50" y="66" textAnchor="middle" className="fill-gray-500 text-[9px] dark:fill-gray-400">of 100</text>
    </svg>
  );
}

function Overview({
  health,
  homeName,
  counts,
  onOpen,
}: {
  health: ReturnType<typeof treeHealth>;
  homeName: string | null;
  counts: { hints: number; problems: number; duplicates: number; isolated: number };
  onOpen: (s: Section) => void;
}) {
  const cards: { label: string; value: number; help: string; section?: Section; tone: string }[] = [
    { label: 'Research hints', value: counts.hints, help: homeName ? `Gaps on ${homeName}’s direct line` : 'Set a home person to see hints', section: 'hints', tone: 'text-emerald-600 dark:text-emerald-400' },
    { label: 'Date problems', value: counts.problems, help: 'Impossible or unlikely dates', section: 'problems', tone: 'text-rose-600 dark:text-rose-400' },
    { label: 'Possible duplicates', value: counts.duplicates, help: 'Review side by side; never merged automatically', section: 'duplicates', tone: 'text-amber-600 dark:text-amber-400' },
    { label: 'Unlinked people', value: counts.isolated, help: 'No parents, children, or spouses', tone: 'text-gray-700 dark:text-gray-200' },
  ];
  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <section className="flex flex-col items-center gap-6 rounded-2xl border border-gray-200 bg-gradient-to-br from-emerald-50 to-white p-6 sm:flex-row dark:border-gray-700 dark:from-emerald-950/30 dark:to-gray-800">
        <ScoreRing score={health.score} />
        <div className="w-full flex-1">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Tree health</h2>
          <p className="mb-3 text-sm text-gray-500 dark:text-gray-400">How complete the basics are. Each bar is a share of the people it applies to.</p>
          <ul className="space-y-2">
            {health.metrics.filter((m) => m.of > 0).map((m) => {
              const pct = Math.round((m.have / m.of) * 100);
              return (
                <li key={m.key} className="text-sm">
                  <div className="flex justify-between text-gray-700 dark:text-gray-300">
                    <span>{m.label}</span>
                    <span className="tabular-nums text-gray-500 dark:text-gray-400">{m.have.toLocaleString()} / {m.of.toLocaleString()} · {pct}%</span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
                    <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => {
          const body = (
            <>
              <div className={`text-3xl font-bold tabular-nums ${c.tone}`}>{c.value.toLocaleString()}</div>
              <div className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{c.label}</div>
              <div className="text-xs text-gray-500 dark:text-gray-400">{c.help}</div>
            </>
          );
          return c.section ? (
            <button key={c.label} type="button" onClick={() => onOpen(c.section!)} className="rounded-xl border border-gray-200 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow dark:border-gray-700 dark:bg-gray-800 dark:hover:border-emerald-700">
              {body}
            </button>
          ) : (
            <div key={c.label} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800">{body}</div>
          );
        })}
      </section>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        OpenTree only suggests. It never merges, deletes, or edits people for you, and dismissing a suggestion just hides it in this browser.
      </p>
    </div>
  );
}

function DismissButton({ dismissed, onClick, label = 'Not a problem' }: { dismissed: boolean; onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 rounded-md border border-gray-200 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
    >
      {dismissed ? 'Restore' : label}
    </button>
  );
}

function HintList({
  hints, index, treeId, homeName, getLifespanLabel, onShowInTree, isDismissed, onToggle,
}: {
  hints: ResearchHint[];
  index: FamilyIndex;
  treeId: string;
  homeName: string | null;
  getLifespanLabel: (p: Person) => string;
  onShowInTree: (id: string) => void;
  isDismissed: (h: ResearchHint) => boolean;
  onToggle: (h: ResearchHint) => void;
}) {
  const [limit, setLimit] = useState(PAGE);
  if (!homeName) {
    return <p className="p-6 text-sm text-gray-500 dark:text-gray-400">Choose a home person (center any chart on yourself) to see research hints for your direct line.</p>;
  }
  if (hints.length === 0) {
    return <p className="p-6 text-sm text-gray-500 dark:text-gray-400">No gaps found on {homeName}’s direct line within ten generations.</p>;
  }
  return (
    <>
      <p className="border-b border-gray-100 px-4 py-3 text-sm text-gray-600 dark:border-gray-700 dark:text-gray-300">
        Gaps on {homeName}’s direct line, closest generations first. Each suggests records worth searching; nothing is searched or added automatically.
      </p>
      <ul className="divide-y divide-gray-100 dark:divide-gray-700">
        {hints.slice(0, limit).map((h) => {
          const p = index.byId.get(h.personId)!;
          return (
            <li key={h.personId} className={`flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start ${isDismissed(h) ? 'opacity-50' : ''}`}>
              <div className="w-40 shrink-0 text-xs font-medium uppercase tracking-wide text-gray-400">{h.title}</div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <Link href={`/person/${p.id}?tree=${treeId}`} className="font-medium text-gray-900 hover:text-emerald-600 dark:text-gray-100 dark:hover:text-emerald-400">
                    {fullName(p)}
                  </Link>
                  <span className="text-sm text-gray-500 dark:text-gray-400">{getLifespanLabel(p)}</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {h.kinds.map((k) => (
                    <span key={k} className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">{HINT_LABELS[k]}</span>
                  ))}
                </div>
                {h.suggestions.length > 0 && (
                  <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-gray-600 dark:text-gray-400">
                    {h.suggestions.map((s) => <li key={s}>{s}</li>)}
                  </ul>
                )}
              </div>
              <div className="flex shrink-0 gap-2">
                <button type="button" onClick={() => onShowInTree(p.id)} className="rounded-md border border-gray-200 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700">
                  Show in tree
                </button>
                <DismissButton dismissed={isDismissed(h)} onClick={() => onToggle(h)} label="Dismiss" />
              </div>
            </li>
          );
        })}
      </ul>
      {hints.length > limit && <ShowMore remaining={hints.length - limit} onClick={() => setLimit((l) => l + PAGE)} />}
    </>
  );
}

function ShowMore({ remaining, onClick }: { remaining: number; onClick: () => void }) {
  return (
    <div className="border-t border-gray-200 p-3 text-center dark:border-gray-700">
      <button type="button" onClick={onClick} className="text-sm text-emerald-600 hover:underline dark:text-emerald-400">
        Show more ({remaining.toLocaleString()} remaining)
      </button>
    </div>
  );
}

function ProblemList({
  issues, index, treeId, isDismissed, onToggle,
}: {
  issues: TreeIssue[];
  index: FamilyIndex;
  treeId: string;
  isDismissed: (i: TreeIssue) => boolean;
  onToggle: (i: TreeIssue) => void;
}) {
  const [filter, setFilter] = useState<IssueKind | 'all'>('all');
  const [limit, setLimit] = useState(PAGE);
  const counts = useMemo(() => {
    const map = new Map<IssueKind, number>();
    for (const issue of issues) map.set(issue.kind, (map.get(issue.kind) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [issues]);
  const shown = filter === 'all' ? issues : issues.filter((i) => i.kind === filter);
  if (issues.length === 0) return <p className="p-6 text-sm text-gray-500 dark:text-gray-400">No date problems found.</p>;
  return (
    <>
      <div className="border-b border-gray-100 p-4 dark:border-gray-700">
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Approximate dates get a few years of leeway; step and adoptive parents are not age-checked.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => setFilter('all')} className={`rounded-full px-3 py-1 text-xs ${filter === 'all' ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900' : 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200'}`}>
            All ({issues.length})
          </button>
          {counts.map(([kind, n]) => (
            <button key={kind} type="button" onClick={() => setFilter(kind)} className={`rounded-full px-3 py-1 text-xs ${filter === kind ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900' : 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200'}`}>
              {ISSUE_LABELS[kind]} ({n})
            </button>
          ))}
        </div>
      </div>
      <ul className="divide-y divide-gray-100 dark:divide-gray-700">
        {shown.slice(0, limit).map((issue) => (
          <li key={issueKey(issue)} className={`flex items-start gap-3 px-4 py-3 ${isDismissed(issue) ? 'opacity-50' : ''}`}>
            <span className={`mt-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${issue.severity === 'error' ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' : 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300'}`}>
              {issue.severity === 'error' ? 'Error' : 'Check'}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-gray-500 dark:text-gray-400">{ISSUE_LABELS[issue.kind]}</div>
              <div className="text-sm text-gray-800 dark:text-gray-200">{issue.message}</div>
              <div className="mt-1 flex flex-wrap gap-3 text-xs">
                {issue.personIds.map((id) => {
                  const p = index.byId.get(id);
                  return p ? (
                    <Link key={id} href={`/person/${id}?tree=${treeId}`} className="text-emerald-600 hover:underline dark:text-emerald-400">{fullName(p)}</Link>
                  ) : null;
                })}
              </div>
            </div>
            <DismissButton dismissed={isDismissed(issue)} onClick={() => onToggle(issue)} />
          </li>
        ))}
      </ul>
      {shown.length > limit && <ShowMore remaining={shown.length - limit} onClick={() => setLimit((l) => l + PAGE)} />}
    </>
  );
}

function DuplicateList({
  issues, index, treeId, getLifespanLabel, isDismissed, onToggle,
}: {
  issues: TreeIssue[];
  index: FamilyIndex;
  treeId: string;
  getLifespanLabel: (p: Person) => string;
  isDismissed: (i: TreeIssue) => boolean;
  onToggle: (i: TreeIssue) => void;
}) {
  const [limit, setLimit] = useState(50);
  if (issues.length === 0) return <p className="p-6 text-sm text-gray-500 dark:text-gray-400">No likely duplicates found.</p>;
  const rows = (p: Person): [string, string][] => {
    const [f, m] = chartParents(index, p.id);
    const spouses = (index.spouses.get(p.id) ?? []).map((id) => fullName(index.byId.get(id)));
    return [
      ['Lifespan', getLifespanLabel(p) || '—'],
      ['Born in', p.birthPlace || '—'],
      ['Died in', p.deathPlace || '—'],
      ['Parents', [f, m].filter(Boolean).map((id) => fullName(index.byId.get(id!))).join(' & ') || '—'],
      ['Spouses', spouses.join(', ') || '—'],
      ['Children', String(index.children.get(p.id)?.length ?? 0)],
    ];
  };
  return (
    <>
      <p className="border-b border-gray-100 px-4 py-3 text-sm text-gray-600 dark:border-gray-700 dark:text-gray-300">
        People with the same first name, a similar-sounding surname, and compatible dates. Differences are highlighted. If they are the same person, fix it by hand from their profiles; OpenTree never merges automatically.
      </p>
      <ul className="space-y-3 p-4">
        {issues.slice(0, limit).map((issue) => {
          const [a, b] = issue.personIds.map((id) => index.byId.get(id));
          if (!a || !b) return null;
          const ra = new Map(rows(a));
          const rb = new Map(rows(b));
          const differs = (k: string) => ra.get(k) !== '—' && rb.get(k) !== '—' && ra.get(k) !== rb.get(k);
          return (
            <li key={issueKey(issue)} className={`rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800 ${isDismissed(issue) ? 'opacity-50' : ''}`}>
              <div className="grid gap-4 sm:grid-cols-2">
                {[a, b].map((p) => (
                  <div key={p.id} className="min-w-0">
                    <Link href={`/person/${p.id}?tree=${treeId}`} className="font-semibold text-gray-900 hover:text-emerald-600 dark:text-gray-100 dark:hover:text-emerald-400">{fullName(p)}</Link>
                    <dl className="mt-2 grid grid-cols-[5.5rem_1fr] gap-x-2 gap-y-1 text-xs">
                      {rows(p).map(([k, v]) => (
                        <div key={k} className="contents">
                          <dt className="text-gray-400">{k}</dt>
                          <dd className={`truncate ${differs(k) ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-gray-700 dark:text-gray-300'}`} title={differs(k) ? `${v} (differs)` : v}>{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex justify-end">
                <DismissButton dismissed={isDismissed(issue)} onClick={() => onToggle(issue)} label="Not the same person" />
              </div>
            </li>
          );
        })}
      </ul>
      {issues.length > limit && <ShowMore remaining={issues.length - limit} onClick={() => setLimit((l) => l + 50)} />}
    </>
  );
}
