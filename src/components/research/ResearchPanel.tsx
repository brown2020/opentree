'use client';

import { useEffect, useMemo, useState } from 'react';
import { ConfirmModal } from '@/components/ui/Modal';
import { ResearcherPanel } from '@/components/researcher/ResearcherPanel';
import { isActive } from '@/lib/researcher/journal';
import { loadResearcherSettings, useResearcherStore } from '@/lib/researcher/session';
import { findSeeds } from '@/lib/research/engine';
import type { RunState } from '@/lib/research/journal';
import {
  connectFamilySearch, continueResearch, loadSources, pauseResearch, startResearch, undoResearch, useResearchStore, type ResearchView,
} from '@/lib/research/session';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import type { Person, Tree } from '@/lib/types';
import { SproutIcon } from './GrowButton';
import { LiveDot } from './ResearchProvider';
import { ResearchFeed } from './ResearchFeed';
import { ReviewQueue } from './ReviewQueue';
import { SourceList } from './SourceList';
import { StartPerson } from './StartPerson';

interface ResearchPanelProps {
  tree: Tree;
  user: { uid: string; displayName: string | null };
  index: FamilyIndex;
  persons: Person[];
  homeId: string | null;
  getLifespanLabel: (person: Person) => string;
  onShowPerson: (personId: string) => void;
  onAddPerson: () => void;
}

const DEPTHS = [
  { id: 'quick', label: 'Quick look', hint: 'up to 60 people', options: { maxPeople: 60, maxGenerations: 6 } },
  { id: 'full', label: 'Full search', hint: 'up to 300 people', options: { maxPeople: 300, maxGenerations: 12 } },
  { id: 'deep', label: 'As far as it goes', hint: 'up to 1,000 people', options: { maxPeople: 1000, maxGenerations: 24 } },
] as const;

export function ResearchPanel(props: ResearchPanelProps) {
  const { tree } = props;
  const open = useResearchStore((s) => s.panelOpen);
  const setOpen = useResearchStore((s) => s.setPanelOpen);
  const view = useResearchStore((s) => s.views[tree.id]);
  const sources = useResearchStore((s) => s.sources);
  const settings = useResearcherStore((s) => s.settings);
  const ai = useResearcherStore((s) => s.views[tree.id]?.data);
  // A link to research someone means the AI researcher, whatever was looked at last.
  const sentHere = useResearcherStore((s) => s.startWith !== null && props.index.byId.has(s.startWith));
  const [picked, setPicked] = useState<'ai' | 'free' | null>(null);

  useEffect(() => {
    if (open && !sources) void loadSources().catch(() => undefined);
    if (open && !settings) void loadResearcherSettings().catch(() => undefined);
  }, [open, sources, settings]);

  if (!open) return null;
  const run = view?.state?.latest;
  const hasRun = run && !run.undone && view.phase !== 'idle';
  const freeBusy = view?.phase === 'running' || view?.phase === 'starting';
  const mode = picked ?? (isActive(ai?.view) ? 'ai' : freeBusy || settings?.enabled === false || (hasRun && !ai?.view && !sentHere) ? 'free' : 'ai');
  return (
    <aside
      id="research-panel"
      aria-label="Research"
      className="fixed inset-x-0 bottom-0 z-[45] flex h-[62dvh] flex-col rounded-t-3xl border-t border-gray-200 bg-white shadow-[0_-8px_40px_#312d2026] lg:inset-x-auto lg:inset-y-0 lg:right-0 lg:h-auto lg:w-[420px] lg:rounded-none lg:border-t-0 lg:border-l lg:shadow-none dark:border-gray-700 dark:bg-gray-800"
    >
      <div className="flex items-center justify-between px-5 pt-4 pb-2">
        <h2 className="font-serif text-xl text-gray-900 dark:text-gray-100">Research</h2>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close research" className="grid size-9 place-items-center rounded-full text-xl text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700">
          ×
        </button>
      </div>
      <div role="radiogroup" aria-label="Kind of research" className="mx-5 mb-4 grid grid-cols-2 rounded-full bg-gray-100 p-1 text-sm font-medium dark:bg-gray-900/60">
        {([['ai', 'AI researcher'], ['free', 'Free search']] as const).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => setPicked(id)}
            className="rounded-full py-2 text-gray-600 aria-checked:bg-white aria-checked:text-gray-900 aria-checked:shadow-sm dark:text-gray-300 dark:aria-checked:bg-gray-700 dark:aria-checked:text-gray-100">
            {label}
          </button>
        ))}
      </div>
      {mode === 'ai' ? (
        <ResearcherPanel treeId={tree.id} index={props.index} persons={props.persons} homeId={props.homeId} getLifespanLabel={props.getLifespanLabel} onShowPerson={props.onShowPerson} onAddPerson={props.onAddPerson} />
      ) : (
        <FreeSearch {...props} view={view} run={hasRun ? run : null} />
      )}
    </aside>
  );
}

/** The free search: open family databases, no AI, no credits. */
function FreeSearch({ view, run, ...props }: ResearchPanelProps & { view: ResearchView | undefined; run: RunState | null }) {
  return (
    <>
      {view?.error && (
        <p role="alert" className="mx-5 mb-2 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">{view.error}</p>
      )}
      {!view || view.phase === 'loading' ? (
        <p role="status" className="px-5 text-sm text-gray-500">Loading earlier research…</p>
      ) : view.phase === 'undoing' ? (
        <Undoing view={view} />
      ) : run ? (
        <RunView {...props} view={view} run={run} />
      ) : (
        <StartView {...props} view={view} />
      )}
    </>
  );
}

function StartView({ tree, user, index, persons, homeId, getLifespanLabel, onAddPerson, view }: ResearchPanelProps & { view: ResearchView }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [depth, setDepth] = useState<(typeof DEPTHS)[number]['id']>('full');
  const sources = useResearchStore((s) => s.sources);
  const startId = chosen && index.byId.has(chosen) ? chosen : homeId;
  const start = startId ? index.byId.get(startId) : undefined;
  const seeds = useMemo(() => (startId ? findSeeds(index, startId) : []), [index, startId]);
  const name = start ? `${start.firstName} ${start.lastName}`.trim() : null;
  const dated = seeds.some(({ id }) => {
    const p = index.byId.get(id);
    return p && (p.birthDate || p.birthDateText || p.deathDate || p.deathDateText);
  });
  const undone = view.undone;

  return (
    <div className="flex-1 overflow-y-auto px-5 pb-6">
      {undone && (
        <p role="status" className="mb-4 rounded-xl bg-gray-100 px-4 py-3 text-sm text-gray-700 dark:bg-gray-700 dark:text-gray-200">
          Undone. {undone.removed.toLocaleString()} {undone.removed === 1 ? 'person was' : 'people were'} removed.
          {undone.kept.length > 0 && ` Kept because you had edited or built on them: ${undone.kept.slice(0, 5).join(', ')}${undone.kept.length > 5 ? ` and ${undone.kept.length - 5} more` : ''}.`}
        </p>
      )}
      <p className="text-[15px] leading-relaxed text-gray-600 dark:text-gray-300">
        OpenTree looks up your ancestors in open family databases, follows their parents generation by generation, and saves what it finds, with a source for every fact. It uses no AI and no credits, and runs while OpenTree is open.
      </p>

      <StartPerson name={name} persons={persons} getLifespanLabel={getLifespanLabel} onChoose={setChosen}>
        {start && seeds.length > 0 && (
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            {seeds.length === 1 ? '1 person' : `${seeds.length} people`} on this line can be looked up now.
          </p>
        )}
      </StartPerson>

      {seeds.length === 0 ? (
        <div className="mt-4 rounded-2xl bg-amber-50 p-4 text-sm leading-relaxed text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
          <p>
            Living people are never looked up, so research needs one ancestor who has died. Add a parent, grandparent, or great-grandparent with a birth or death year, and link them to {name ?? 'your tree'}.
          </p>
          <button type="button" onClick={onAddPerson} className="mt-3 rounded-full bg-amber-900 px-4 py-2 font-medium text-white hover:bg-amber-950 dark:bg-amber-200 dark:text-amber-950">
            Add an ancestor
          </button>
        </div>
      ) : (
        <>
          {!dated && (
            <p className="mt-4 rounded-2xl bg-amber-50 p-4 text-sm leading-relaxed text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
              Nobody on this line has a birth or death year yet, so a name is all there is to go on. Even “about 1840” makes a match far more likely.
            </p>
          )}
          <fieldset className="mt-4">
            <legend className="mb-2 text-sm text-gray-500 dark:text-gray-400">How far to look</legend>
            <div className="grid grid-cols-3 gap-2">
              {DEPTHS.map((d) => (
                <label key={d.id} className="cursor-pointer rounded-xl border border-gray-200 p-3 text-center text-sm has-checked:border-emerald-600 has-checked:bg-emerald-50 has-focus-visible:outline-2 has-focus-visible:outline-emerald-600 dark:border-gray-700 dark:has-checked:bg-emerald-950/50">
                  <input type="radio" name="depth" value={d.id} checked={depth === d.id} onChange={() => setDepth(d.id)} className="sr-only" />
                  <span className="block font-medium text-gray-900 dark:text-gray-100">{d.label}</span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400">{d.hint}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <button
            type="button"
            onClick={() => startId && void startResearch({ treeId: tree.id, ownerId: tree.userId, userId: user.uid, displayName: user.displayName }, startId, DEPTHS.find((d) => d.id === depth)!.options)}
            disabled={view.phase === 'starting'}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-emerald-700 py-3.5 font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-60"
          >
            <SproutIcon /> {view.phase === 'starting' ? 'Starting…' : 'Start research'}
          </button>
        </>
      )}
      {view.phase === 'other-tab' && <OtherTab />}
      <h3 className="mt-7 mb-2 font-serif text-lg text-gray-900 dark:text-gray-100">Where it looks</h3>
      <SourceList sources={sources} onConnect={() => connectFamilySearch(tree.id)} />
    </div>
  );
}

const OtherTab = () => (
  <p role="status" className="mt-4 rounded-xl bg-gray-100 px-4 py-3 text-sm text-gray-700 dark:bg-gray-700 dark:text-gray-200">
    Research on this tree is running in another tab. Close that tab, then continue here.
  </p>
);

const earliest = (run: RunState) => run.adds.reduce<number | null>((min, a) => {
  const year = Number(/\d{3,4}/.exec(a.life)?.[0] ?? NaN);
  return Number.isNaN(year) || (min !== null && min <= year) ? min : year;
}, null);

function RunView({ tree, index, view, run, onShowPerson }: ResearchPanelProps & { view: ResearchView; run: RunState }) {
  const [tab, setTab] = useState<'found' | 'review' | 'sources'>('found');
  const [confirmUndo, setConfirmUndo] = useState(false);
  const sources = useResearchStore((s) => s.sources);
  const running = view.phase === 'running' || view.phase === 'starting';
  const generations = run.adds.reduce((max, a) => Math.max(max, a.gen), 0);
  const oldest = earliest(run);
  const stats = [
    [run.adds.length.toLocaleString(), run.adds.length === 1 ? 'person added' : 'people added'],
    [String(generations), generations === 1 ? 'generation back' : 'generations back'],
    [oldest === null ? '–' : String(oldest), 'earliest year'],
  ];
  const tabs = [
    ['found', 'Found'],
    ['review', `To review${run.reviews.length ? ` (${run.reviews.length})` : ''}`],
    ['sources', 'Sources'],
  ] as const;

  return (
    <>
      <div className="px-5 pb-3">
        <dl className="grid grid-cols-3 gap-2 rounded-2xl bg-gray-100 px-2 py-3 text-center dark:bg-gray-900/60">
          {stats.map(([value, label]) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
              <dd className="font-serif text-3xl tabular-nums text-gray-900 dark:text-gray-100">{value}</dd>
            </div>
          ))}
        </dl>
        {running ? (
          <div className="mt-3 flex items-start gap-3">
            <div className="flex min-w-0 flex-1 items-start gap-3 pt-1.5" role="status">
              <span className="mt-1.5"><LiveDot /></span>
              <ul className="min-w-0 flex-1 text-sm text-gray-600 dark:text-gray-300">
                {(view.activity.length ? view.activity.slice(0, 2) : ['Working through the family…']).map((line) => <li key={line} className="truncate">{line}</li>)}
              </ul>
            </div>
            <button type="button" onClick={() => void pauseResearch(tree.id)} className="rounded-full border border-gray-300 px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-100 dark:hover:bg-gray-700">
              Pause
            </button>
          </div>
        ) : (
          <Rest view={view} run={run} treeId={tree.id} onUndo={() => setConfirmUndo(true)} />
        )}
      </div>
      <div role="tablist" aria-label="Research results" className="flex gap-1 border-b border-gray-200 px-4 dark:border-gray-700">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm font-medium text-gray-500 aria-selected:border-emerald-600 aria-selected:text-gray-900 dark:text-gray-400 dark:aria-selected:text-gray-100">
            {label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3" role="tabpanel">
        {tab === 'found' && <ResearchFeed run={run} index={index} running={running} onShowPerson={onShowPerson} />}
        {tab === 'review' && <ReviewQueue treeId={tree.id} run={run} index={index} />}
        {tab === 'sources' && <SourceList sources={sources} onConnect={() => connectFamilySearch(tree.id)} />}
      </div>
      <ConfirmModal
        isOpen={confirmUndo}
        onClose={() => setConfirmUndo(false)}
        onConfirm={() => { setConfirmUndo(false); void undoResearch(tree.id); }}
        title="Undo this research?"
        message={`This removes the ${run.adds.length.toLocaleString()} people this research added, and the details and photos it filled in. Anyone you have edited or built on since is kept.`}
        confirmLabel="Undo research"
        variant="danger"
      />
    </>
  );
}

/** What happened and what can be done next, when research is not running. */
function Rest({ view, run, treeId, onUndo }: { view: ResearchView; run: RunState; treeId: string; onUndo: () => void }) {
  const full = run.adds.length >= run.options.maxPeople;
  const deep = run.pending.some((w) => w.kind !== 'story' && w.gen >= run.options.maxGenerations);
  const paused = view.phase === 'paused';
  const message = paused
    ? 'Paused. Everything found so far is saved.'
    : full ? `Stopped at the limit of ${run.options.maxPeople.toLocaleString()} people. There is more to find.`
    : deep ? `Reached ${run.options.maxGenerations} generations. There is more further back.`
    : view.failures > 0 ? 'Some sources did not answer. Try the rest again in a few minutes.'
    : run.adds.length === 0 ? 'No open source has these ancestors yet. Adding dates, places, a spouse, or one more generation gives it more to match on.'
    : 'Finished. These sources have nothing more for this line.';
  const canContinue = paused || run.pending.length > 0;
  const more = full || deep ? { maxPeople: Math.max(run.options.maxPeople, run.adds.length + 300), maxGenerations: run.options.maxGenerations + (deep ? 8 : 0) } : undefined;
  return (
    <div className="mt-3">
      <p role="status" className="text-sm leading-relaxed text-gray-600 dark:text-gray-300">{message}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {canContinue ? (
          <button type="button" onClick={() => void continueResearch(treeId, paused ? undefined : more)} className="rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">
            Keep going
          </button>
        ) : (
          <NewSearch treeId={treeId} />
        )}
        {(run.adds.length > 0 || run.fills.length > 0) && (
          <button type="button" onClick={onUndo} className="rounded-full border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-800 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-100 dark:hover:bg-gray-700">
            Undo
          </button>
        )}
      </div>
      {view.phase === 'other-tab' && <OtherTab />}
    </div>
  );
}

const NewSearch = ({ treeId }: { treeId: string }) => (
  <button type="button" onClick={() => showStart(treeId)} className="rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">
    Research again
  </button>
);
const showStart = (treeId: string) => useResearchStore.setState((s) => ({ views: { ...s.views, [treeId]: { ...s.views[treeId], phase: 'idle' } } }));

function Undoing({ view }: { view: ResearchView }) {
  const share = view.undo ? view.undo.done / Math.max(1, view.undo.total) : 0;
  return (
    <div className="px-5" role="status">
      <p className="text-sm text-gray-600 dark:text-gray-300">Taking the research back out of your tree…</p>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
        <div className="h-full rounded-full bg-emerald-600 transition-[width]" style={{ width: `${Math.round(share * 100)}%` }} />
      </div>
    </div>
  );
}
