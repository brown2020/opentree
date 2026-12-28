'use client';

import { useMemo, useState } from 'react';
import { CreditsHint } from '@/components/credits/CreditsHint';
import { ConfirmModal } from '@/components/ui/Modal';
import { LiveDot } from '@/components/research/ResearchProvider';
import { StartPerson } from '@/components/research/StartPerson';
import { SproutIcon } from '@/components/research/GrowButton';
import { MIN_RESUME_CREDITS, nextDepth, type ResearchDepth } from '@/lib/researcher/config';
import { clearDraft, readDraft, saveDraft } from '@/lib/researcher/draft';
import { isActive, type ResearcherState } from '@/lib/researcher/journal';
import { clearUndone, pauseResearcher, resumeResearcher, startResearcher, stopResearcher, undoResearcher, useResearcherStore, type ResearcherView } from '@/lib/researcher/session';
import { seedTasks } from '@/lib/researcher/tasks';
import type { RunView as LiveRun } from '@/lib/researcher/types';
import { useAuthStore } from '@/lib/stores/authStore';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import type { Person } from '@/lib/types';
import { FindingList, earliestYear } from './FindingList';
import { LeadList } from './LeadList';
import { NoteList } from './NoteList';

export interface ResearcherPanelProps {
  treeId: string;
  index: FamilyIndex;
  persons: Person[];
  homeId: string | null;
  getLifespanLabel: (person: Person) => string;
  onShowPerson: (personId: string) => void;
  onAddPerson: () => void;
}

const PRIMARY = 'rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60';
const SECONDARY = 'rounded-full border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-800 hover:bg-gray-100 disabled:opacity-60 dark:border-gray-600 dark:text-gray-100 dark:hover:bg-gray-700';

export function ResearcherPanel(props: ResearcherPanelProps) {
  const view = useResearcherStore((s) => s.views[props.treeId]);
  const [starting, setStarting] = useState(false);
  if (!view?.data) return view?.error ? <Alert text={view.error} /> : <p role="status" className="px-5 text-sm text-gray-500">Loading…</p>;
  if (view.busy === 'undoing') return <Undoing view={view} />;
  const { data } = view;
  return (
    <>
      {view.error && <Alert text={view.error} />}
      {data.view && data.run && !(starting && !isActive(data.view))
        ? <RunBody {...props} view={view} data={data} run={data.view} onNew={() => setStarting(true)} />
        : <StartBody {...props} view={view} data={data} onStarted={() => setStarting(false)} />}
    </>
  );
}

const Alert = ({ text }: { text: string }) => <p role="alert" className="mx-5 mb-2 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">{text}</p>;

function StartBody({ treeId, index, persons, homeId, getLifespanLabel, onAddPerson, view, data, onStarted }: ResearcherPanelProps & { view: ResearcherView; data: ResearcherState; onStarted: () => void }) {
  const settings = useResearcherStore((s) => s.settings);
  const [chosen, setChosen] = useState<string | null>(null);
  const [depth, setDepth] = useState<ResearchDepth['id']>(() => readDraft(treeId)?.depth ?? 'standard');
  const [question, setQuestion] = useState(() => readDraft(treeId)?.question ?? '');
  const credits = useCreditsStore((s) => s.summary);
  const startWith = useResearcherStore((s) => s.startWith);
  const wanted = chosen ?? startWith;
  const startId = wanted && index.byId.has(wanted) ? wanted : homeId;
  const start = startId ? index.byId.get(startId) : undefined;
  const name = start ? `${start.firstName} ${start.lastName}`.trim() : null;
  const line = useMemo(() => (startId ? seedTasks(index, startId, new Map()) : []), [index, startId]);
  const { undone } = view;

  if (!settings) return <p role="status" className="px-5 text-sm text-gray-500">Loading…</p>;
  if (!settings.enabled) {
    return (
      <div className="px-5 text-[15px] leading-relaxed text-gray-600 dark:text-gray-300">
        <p>The AI researcher is not available here yet.</p>
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">{settings.reason} The free search works without it.</p>
      </div>
    );
  }
  const price = settings.depths.find((d) => d.id === depth)?.credits ?? 0;
  const short = credits !== null && credits.usable < price;
  const begin = async () => {
    if (!startId) return;
    clearUndone(treeId);
    clearDraft();
    await startResearcher(treeId, { personId: startId, depth, ...(question.trim() ? { question: question.trim() } : {}) });
    onStarted();
  };

  return (
    <div className="flex-1 overflow-y-auto px-5 pb-6">
      {undone && (
        <p role="status" className="mb-4 rounded-xl bg-gray-100 px-4 py-3 text-sm text-gray-700 dark:bg-gray-700 dark:text-gray-200">
          Undone. {undone.removed.toLocaleString()} {undone.removed === 1 ? 'person was' : 'people were'} removed.
          {undone.kept.length > 0 && ` Kept because you had edited or built on them: ${undone.kept.slice(0, 5).join(', ')}${undone.kept.length > 5 ? ` and ${undone.kept.length - 5} more` : ''}.`}
        </p>
      )}
      {settings.testModel && <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">Test mode: a scripted stand-in with made-up sources, not real research.</p>}
      <p className="text-[15px] leading-relaxed text-gray-600 dark:text-gray-300">
        An AI researcher searches the web, reads old books, records, and newspapers, and follows every branch it finds. A second one checks each find against its source before it goes into your tree. You can close this page; it carries on.
      </p>
      <StartPerson name={name} persons={persons} getLifespanLabel={getLifespanLabel} onChoose={setChosen}>
        {start && line.length > 0 && <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{line.length === 1 ? '1 ancestor' : `${line.length} ancestors and relatives`} to look into</p>}
      </StartPerson>
      {line.length === 0 ? (
        <div className="mt-4 rounded-2xl bg-amber-50 p-4 text-sm leading-relaxed text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
          <p>Living people are never looked up, so research needs one ancestor who has died. Add a parent, grandparent, or great-grandparent with a birth or death year, and link them to {name ?? 'your tree'}.</p>
          <button type="button" onClick={onAddPerson} className="mt-3 rounded-full bg-amber-900 px-4 py-2 font-medium text-white hover:bg-amber-950 dark:bg-amber-200 dark:text-amber-950">Add an ancestor</button>
        </div>
      ) : (
        <>
          <label className="mt-4 block text-sm text-gray-500 dark:text-gray-400">
            Anything it should know or look for? (optional)
            <textarea
              value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={500} rows={2}
              placeholder="The family said they came from Cork around 1850"
              className="mt-1.5 w-full resize-none rounded-xl border border-gray-300 bg-transparent px-3.5 py-2.5 text-[15px] text-gray-900 placeholder:text-gray-400 focus:border-emerald-600 focus:outline-none dark:border-gray-600 dark:text-gray-100"
            />
          </label>
          <fieldset className="mt-4">
            <legend className="mb-2 text-sm text-gray-500 dark:text-gray-400">How far to look</legend>
            <div className="divide-y divide-gray-200 overflow-hidden rounded-2xl border border-gray-200 dark:divide-gray-700 dark:border-gray-700">
              {settings.depths.map((d) => (
                <label key={d.id} className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2 has-checked:bg-emerald-50 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-emerald-600 dark:has-checked:bg-emerald-950/50">
                  <input type="radio" name="ai-depth" value={d.id} checked={depth === d.id} onChange={() => setDepth(d.id)} className="size-4 shrink-0 accent-emerald-700" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium text-gray-900 dark:text-gray-100">{d.label}</span>
                    <span className="block text-sm text-gray-600 dark:text-gray-400">{d.hint}</span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums text-gray-600 dark:text-gray-300">up to {d.credits.toLocaleString()} credits</span>
                </label>
              ))}
            </div>
          </fieldset>
          {short ? (
            <CreditsHint need={price} className="mt-4" returnTo={`/tree/${treeId}${startId ? `?research=${startId}` : ''}`} onOpen={() => saveDraft(treeId, { depth, question })} />
          ) : (
            <button type="button" onClick={() => void begin()} disabled={view.busy !== null || !startId} className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-emerald-700 py-3.5 font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-60">
              <SproutIcon /> {view.busy === 'starting' ? 'Starting…' : 'Start the researcher'}
            </button>
          )}
          <p className="mt-3 text-center text-sm text-gray-500 dark:text-gray-400">
            {credits && `You have ${credits.balance.toLocaleString()} credits. `}What the search does not use comes back. You can pause or stop it at any time.
          </p>
        </>
      )}
      {data.leads.length > 0 && (
        <div className="mt-8"><LeadList treeId={treeId} leads={data.leads} index={index} /></div>
      )}
      <p className="mt-8 text-sm leading-relaxed text-gray-500 dark:text-gray-400">
        Only relatives who have died are looked up. Their names, dates, and places are sent to AI models and search services. Living people, and anything from FamilySearch, are left out.
      </p>
    </div>
  );
}

function RunBody({ treeId, index, onShowPerson, view, data, run, onNew }: ResearcherPanelProps & { view: ResearcherView; data: ResearcherState; run: LiveRun; onNew: () => void }) {
  const [tab, setTab] = useState<'found' | 'leads' | 'notes'>('found');
  const [confirmUndo, setConfirmUndo] = useState(false);
  const settings = useResearcherStore((s) => s.settings);
  const uid = useAuthStore((s) => s.user?.uid);
  const usable = useCreditsStore((s) => s.summary?.usable);
  const active = isActive(run);
  const paused = run.status === 'paused';
  const mine = run.userId === uid;
  const next = settings && settings.depths.length > 0 ? nextDepth(settings.depths, run.creditsLimit, usable) : null;
  const added = data.run?.adds.length ?? 0;
  const leads = data.leads.filter((l) => index.byId.has(l.finding.subjectId)).length;
  const oldest = earliestYear(data.findings);
  const stats = [
    [added.toLocaleString(), added === 1 ? 'person added' : 'people added'],
    [oldest === null ? '–' : String(oldest), 'earliest year'],
    [(run.counts.pages + run.counts.documents).toLocaleString(), 'sources read'],
  ];
  const tabs = [['found', 'Found'], ['leads', `Leads${leads ? ` (${leads})` : ''}`], ['notes', 'Notes']] as const;
  const changed = added > 0 || (data.run?.fills.length ?? 0) > 0;
  const goOn = () => void startResearcher(treeId, { personId: run.startPersonId, depth: next?.id ?? 'quick', continueFrom: run.runId, ...(run.question ? { question: run.question } : {}) });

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
        {active ? (
          <div className="mt-3" role="status">
            <ul className="space-y-2">
              {run.status === 'pausing' && <li className="text-sm text-gray-600 dark:text-gray-300">Pausing after {run.lanes.length > 0 ? 'these' : 'this step'}…</li>}
              {run.status === 'stopping' ? <li className="text-sm text-gray-600 dark:text-gray-300">Finishing up…</li>
                : run.lanes.length === 0 ? run.status !== 'pausing' && <li className="flex items-center gap-3 text-sm text-gray-600 dark:text-gray-300"><LiveDot /> Getting ready…</li>
                : run.lanes.map((lane) => (
                  <li key={lane.personId} className="flex items-start gap-3 text-sm">
                    <span className="mt-1.5"><LiveDot /></span>
                    <span className="min-w-0"><span className="block font-medium text-gray-900 dark:text-gray-100">{lane.name}</span><span className="block truncate text-gray-500 dark:text-gray-400">{lane.doing}</span></span>
                  </li>
                ))}
            </ul>
            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="text-sm text-gray-500 dark:text-gray-400">{run.creditsUsed.toLocaleString()} of {run.creditsLimit.toLocaleString()} credits. You can close this page.</p>
              <div className="flex shrink-0 gap-2">
                {run.status === 'running' && <button type="button" onClick={() => void pauseResearcher(treeId)} disabled={view.busy !== null} className={`${SECONDARY} px-4!`}>Pause</button>}
                <button type="button" onClick={() => void stopResearcher(treeId)} disabled={run.status === 'stopping' || view.busy !== null} className={`${SECONDARY} px-4!`}>Stop</button>
              </div>
            </div>
          </div>
        ) : paused ? (
          <div className="mt-3">
            <p role="status" className="text-sm leading-relaxed text-gray-600 dark:text-gray-300">
              Paused. {run.creditsUsed.toLocaleString()} of {run.creditsLimit.toLocaleString()} credits used, and the rest are back in {mine ? 'your' : 'their'} balance.{!mine && ' Only the person who started it can go on with it.'}
            </p>
            {mine && <CreditsHint need={MIN_RESUME_CREDITS} className="mt-3" />}
            <div className="mt-3 flex flex-wrap gap-2">
              {mine && <button type="button" onClick={() => void resumeResearcher(treeId)} disabled={view.busy !== null} className={PRIMARY}>{view.busy === 'resuming' ? 'Going on…' : 'Go on'}</button>}
              <button type="button" onClick={() => void stopResearcher(treeId)} disabled={view.busy !== null} className={SECONDARY}>Stop for good</button>
              {changed && <button type="button" onClick={() => setConfirmUndo(true)} disabled={view.busy !== null} className={SECONDARY}>Undo</button>}
            </div>
          </div>
        ) : (
          <div className="mt-3">
            <p role="status" className="text-sm leading-relaxed text-gray-600 dark:text-gray-300">{run.message} It used {run.creditsUsed.toLocaleString()} credits.{run.counts.tasksLeft > 0 && next && ` Going on can use up to ${next.credits.toLocaleString()} more.`}</p>
            {run.counts.tasksLeft > 0 && next && <CreditsHint need={next.credits} className="mt-3" returnTo={`/tree/${treeId}?research=${run.startPersonId}`} />}
            <div className="mt-3 flex flex-wrap gap-2">
              {run.counts.tasksLeft > 0
                ? <button type="button" onClick={goOn} disabled={view.busy !== null} className={PRIMARY}>{view.busy === 'starting' ? 'Starting…' : 'Keep going'}</button>
                : <button type="button" onClick={onNew} className={PRIMARY}>Research again</button>}
              {run.counts.tasksLeft > 0 && <button type="button" onClick={onNew} className={SECONDARY}>New search</button>}
              {changed && <button type="button" onClick={() => setConfirmUndo(true)} disabled={view.busy !== null} className={SECONDARY}>Undo</button>}
            </div>
          </div>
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
        {tab === 'found' && <FindingList findings={data.findings} index={index} running={active} onShowPerson={onShowPerson} />}
        {tab === 'leads' && <LeadList treeId={treeId} leads={data.leads} index={index} />}
        {tab === 'notes' && <NoteList notes={data.notes} index={index} onShowPerson={onShowPerson} />}
      </div>
      <ConfirmModal
        isOpen={confirmUndo}
        onClose={() => setConfirmUndo(false)}
        onConfirm={() => { setConfirmUndo(false); void undoResearcher(treeId); }}
        title="Undo this research?"
        message={`This removes the ${added.toLocaleString()} people the researcher added and the details it filled in. Anyone you have edited or built on since is kept. Credits already used are not given back.`}
        confirmLabel="Undo research"
        variant="danger"
      />
    </>
  );
}

function Undoing({ view }: { view: ResearcherView }) {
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
