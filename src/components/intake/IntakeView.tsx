'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { CreditsHint } from '@/components/credits/CreditsHint';
import { Button } from '@/components/ui/Button';
import { MAX_CREDITS } from '@/lib/intake/costs';
import { addMaterial, clearDone, keepUnread, loadAdditions, readAgain, saveItem, undoItem, updateItem, useIntakeStore, type IntakeItem, type SaveChoices } from '@/lib/intake/session';
import { useRecorder } from '@/lib/intake/useRecorder';
import type { RunState } from '@/lib/research/journal';
import type { ResearchContext } from '@/lib/research/firestoreIO';
import { updateTree } from '@/lib/firebase/firestore';
import { loadResearcherSettings, useResearcherStore } from '@/lib/researcher/session';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import type { Person, Tree } from '@/lib/types';
import { ItemReview } from './ItemReview';
import { RecordButton, RecorderStatus } from './RecordButton';

interface IntakeViewProps { ctx: ResearchContext; tree: Tree; index: FamilyIndex; persons: Person[]; getLifespanLabel: (person: Person) => string }

const NONE: IntakeItem[] = [];
const ACCEPT = { 'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif'], 'application/pdf': ['.pdf'] };

/** Drop in everything: words, voices, pictures, papers. Read first, looked at together, then saved. */
export function IntakeView({ ctx, tree, index, persons, getLifespanLabel }: IntakeViewProps) {
  const { treeId } = ctx;
  const items = useIntakeStore((s) => s.items[treeId]) ?? NONE;
  const settings = useResearcherStore((s) => s.settings);
  const balance = useCreditsStore((s) => s.summary?.balance);
  const [addingMore, setAddingMore] = useState(false);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const centered = useRef(false);
  const [lastKept, setLastKept] = useState<string[]>([]);
  const [before, setBefore] = useState<RunState[]>([]);
  const recorder = useRecorder(treeId, useCallback((said: string) => setText((t) => `${t}${t && !/\s$/.test(t) ? ' ' : ''}${said}`), []));

  useEffect(() => { void loadResearcherSettings(); }, []);
  const refreshAdditions = useCallback(() => loadAdditions(treeId).then(setBefore).catch(() => undefined), [treeId]);
  useEffect(() => { void refreshAdditions(); }, [refreshAdditions]);

  const busy = items.some((i) => ['waiting', 'reading', 'ready', 'failed', 'saving'].includes(i.state));
  const unsaved = busy || text.trim().length > 0 || files.length > 0 || recorder.recording;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    accept: ACCEPT, maxSize: 25 * 1024 * 1024, noClick: true, noKeyboard: true,
    onDrop: (accepted, rejected) => {
      setFiles((f) => [...f, ...accepted]);
      setProblem(rejected.length ? `${rejected.map((r) => r.file.name).slice(0, 3).join(', ')}${rejected.length > 3 ? ` and ${rejected.length - 3} more` : ''} could not be added. Use photos or PDFs of up to 25 MB.` : null);
    },
  });

  const pieces = files.length + (text.trim() ? 1 : 0);
  const off = settings?.enabled === false;
  const current = items.find((i) => i.state === 'ready' || i.state === 'saving');
  const reading = items.filter((i) => i.state === 'waiting' || i.state === 'reading').length;
  const ready = items.filter((i) => i.state === 'ready' || i.state === 'saving').length;
  const failed = items.filter((i) => i.state === 'failed');
  const saved = items.filter((i) => i.state === 'saved');
  const earlier = useMemo(() => before.filter((r) => !saved.some((s) => s.result?.run.runId === r.runId)), [before, saved]);

  const begin = () => {
    addMaterial(treeId, files, text);
    setText('');
    setFiles([]);
    setAddingMore(false);
  };
  const save = async (item: IntakeItem, choices: SaveChoices) => {
    await saveItem(ctx, item, choices);
    const added = useIntakeStore.getState().items[treeId]?.find((i) => i.id === item.id)?.result?.people;
    if (added?.length && !tree.rootPersonId && !centered.current && ctx.userId === ctx.ownerId) {
      // A tree that starts here needs someone in the middle: whoever is telling the story, or the first person named.
      centered.current = true;
      const teller = item.reading?.people.find((p) => p.teller);
      const name = teller && choices.people.find((c) => c.ref === teller.ref);
      await updateTree(treeId, { rootPersonId: (added.find((p) => name && p.name === `${name.given} ${name.surname}`.trim()) ?? added[0]).id }).catch(() => { centered.current = false; });
    }
    setLastKept(choices.keepWith.filter((k) => index.byId.has(k)));
  };

  // While there are things to look at, the page is about them.
  const composing = !(reading > 0 || current || failed.length > 0) || addingMore || pieces > 0 || recorder.recording || recorder.pending > 0;
  const composer = (
    <>
      <div {...getRootProps()} className={`mt-7 rounded-3xl bg-white shadow-sm ring-1 transition-shadow dark:bg-gray-800 ${isDragActive ? 'ring-4 ring-emerald-500' : 'ring-gray-200 dark:ring-gray-700'}`}>
        <input {...getInputProps({ 'aria-label': 'Add photos and papers' })} />
        <textarea
          value={text} onChange={(e) => setText(e.target.value)} rows={6} aria-label="What you remember"
          placeholder="My grandmother Rosa was born in Trieste around 1902. She married a baker called Luigi…"
          className="w-full resize-y rounded-t-3xl bg-transparent px-5 pt-5 text-lg leading-relaxed text-gray-900 placeholder:text-gray-500 focus:outline-none sm:px-7 sm:pt-6 dark:text-gray-100 dark:placeholder:text-gray-400"
        />
        {files.length > 0 && (
          <ul className="flex flex-wrap gap-2 px-5 pb-1 sm:px-7">
            {files.map((f, i) => (
              <li key={`${f.name}${i}`} className="flex max-w-full items-center gap-1 rounded-full bg-gray-100 pl-4 text-sm text-gray-800 dark:bg-gray-700 dark:text-gray-100">
                <span className="truncate">{f.name}</span>
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((list) => list.filter((x) => x !== f))} className="grid size-11 shrink-0 place-items-center text-lg">×</button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-3 p-4 sm:px-6 sm:pb-6">
          {recorder.supported && !off && <RecordButton recorder={recorder} label="Speak" />}
          <button type="button" onClick={open} className="min-h-12 rounded-full bg-gray-100 px-5 text-[15px] font-semibold text-gray-900 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-100 dark:hover:bg-gray-600">Photos and papers</button>
          <Button size="lg" className="min-h-12 rounded-full! px-7 max-sm:w-full sm:ml-auto" disabled={pieces === 0 || recorder.recording || recorder.pending > 0 || off} onClick={begin}>{pieces > 1 ? `Read these ${pieces}` : 'Read this'}</Button>
        </div>
      </div>
      <div className="mt-3"><RecorderStatus recorder={recorder} /></div>
      {problem && <p role="alert" className="mt-2 text-[15px] text-red-800 dark:text-red-300">{problem}</p>}
      {off ? (
        <p className="mt-3 rounded-2xl bg-amber-50 px-4 py-3 text-[15px] text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">Reading with AI is not set up on this server. You can still add people, photos, and documents on each person’s page.</p>
      ) : (
        <p className="mt-3 text-sm leading-relaxed text-gray-600 dark:text-gray-300">
          What you add is sent to an AI model to be read. A photo takes about 1 credit, a minute of talking about 1, a letter about 5 to 10, and nothing more than {MAX_CREDITS.read}.{balance !== undefined && ` You have ${balance.toLocaleString()}.`} Please leave out pages from FamilySearch, which does not allow this.
          {settings?.testModel && <strong className="block text-amber-900 dark:text-amber-200">Test mode: a scripted stand-in reads here, not a real model.</strong>}
        </p>
      )}
    </>
  );

  return (
    <div className="mx-auto max-w-3xl pb-24">
      <Link href={`/tree/${treeId}`} className="inline-flex min-h-11 items-center text-[15px] font-medium text-emerald-700 hover:underline dark:text-emerald-400">‹ {tree.name}</Link>
      <h1 className="mt-1 font-serif text-4xl leading-tight tracking-tight text-gray-900 sm:text-5xl dark:text-gray-100">Add what you have</h1>
      <p className="mt-3 max-w-xl text-lg leading-relaxed text-gray-700 dark:text-gray-200">Tell what you remember, or add photos, letters, and papers. You see what was read in each before anything goes into the tree.</p>

      {!off && <CreditsHint need={MAX_CREDITS.read} className="mt-6" />}
      {composing ? composer : (
        <button type="button" onClick={() => setAddingMore(true)} className="mt-5 min-h-12 rounded-full bg-gray-100 px-5 text-[15px] font-semibold text-gray-900 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-100 dark:hover:bg-gray-600">Add something else</button>
      )}

      {(reading > 0 || ready > 1) && (
        <p role="status" className="mt-8 text-base text-gray-700 dark:text-gray-200">{[reading > 0 && `Reading ${reading}…`, ready > 1 && `${ready} to look at`].filter(Boolean).join(' · ')}</p>
      )}
      {failed.map((item) => (
        <div key={item.id} className="mt-4 rounded-2xl bg-red-50 p-4 text-[15px] text-red-900 dark:bg-red-950 dark:text-red-100">
          <p><strong className="font-medium">{item.name}</strong> was not read. {item.error}</p>
          <div className="mt-1 flex flex-wrap gap-x-5">
            <button type="button" onClick={() => readAgain(treeId, item.id)} className="min-h-11 font-semibold underline">Try again</button>
            <button type="button" onClick={() => keepUnread(treeId, item)} className="min-h-11 font-semibold underline">Keep it without reading</button>
            <button type="button" onClick={() => updateItem(treeId, item.id, { state: 'skipped' })} className="min-h-11 underline">Leave it out</button>
          </div>
        </div>
      ))}
      {current && (
        <div className="mt-6">
          <ItemReview key={current.id} item={current} index={index} persons={persons} homeId={tree.rootPersonId ?? null} isPublic={tree.isPublic} lastKept={lastKept} getLifespanLabel={getLifespanLabel}
            onSave={(choices) => void save(current, choices)} onSkip={() => updateItem(treeId, current.id, { state: 'skipped' })} />
        </div>
      )}

      {saved.length > 0 && (
        <section className="mt-10" aria-labelledby="saved-heading">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="saved-heading" className="font-serif text-3xl text-gray-900 dark:text-gray-100">Saved</h2>
            {!busy && <button type="button" onClick={() => { clearDone(treeId); void refreshAdditions(); }} className="min-h-11 text-[15px] text-gray-600 hover:underline dark:text-gray-300">Clear</button>}
          </div>
          <ul className="mt-2 divide-y divide-gray-200 dark:divide-gray-700">{saved.map((item) => <SavedItem key={item.id} ctx={ctx} item={item} index={index} />)}</ul>
        </section>
      )}
      {earlier.length > 0 && (
        <details className="mt-10">
          <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-medium text-emerald-700 hover:underline dark:text-emerald-400">Added before ({earlier.length})</summary>
          <ul className="mt-2 divide-y divide-gray-200 dark:divide-gray-700">{earlier.map((run) => <EarlierRun key={run.runId} ctx={ctx} run={run} onUndone={refreshAdditions} />)}</ul>
        </details>
      )}
    </div>
  );
}

function SavedItem({ ctx, item, index }: { ctx: ResearchContext; item: IntakeItem; index: FamilyIndex }) {
  const result = item.result!;
  const research = result.people.map((p) => index.byId.get(p.id)).find((p) => p && !p.isLiving);
  return (
    <li className="py-4">
      <p className="text-lg font-medium text-gray-900 dark:text-gray-100">{item.reading?.title ?? item.name}</p>
      {!result.undone && result.people.length > 0 && (
        <p className="mt-0.5 text-base text-gray-700 dark:text-gray-200">
          {result.people.map((p, i) => <span key={p.id}>{i > 0 && ', '}<Link href={`/person/${p.id}?tree=${ctx.treeId}`} className="underline decoration-gray-300 underline-offset-4 hover:decoration-emerald-700">{p.name}</Link>{p.added && ' (new)'}</span>)}
        </p>
      )}
      {!result.undone && [...result.conflicts, ...result.skipped].map((l) => <p key={l} className="mt-1 text-sm text-amber-900 dark:text-amber-200">{l}</p>)}
      <div className="mt-1 flex flex-wrap gap-x-5">
        {!result.undone && research && <Link href={`/tree/${ctx.treeId}?research=${research.id}`} className="inline-flex min-h-11 items-center text-[15px] font-semibold text-emerald-700 hover:underline dark:text-emerald-400">Research {research.firstName}’s family</Link>}
        <UndoButton ctx={ctx} run={result.run} done={result.undone ?? false} onUndone={() => updateItem(ctx.treeId, item.id, { result: { ...result, undone: true } })} />
      </div>
    </li>
  );
}

function EarlierRun({ ctx, run, onUndone }: { ctx: ResearchContext; run: RunState; onUndone: () => void }) {
  return (
    <li className="py-3">
      <p className="text-base text-gray-900 dark:text-gray-100">{run.adds.map((a) => a.name).join(', ') || run.feed[0]?.text || 'Something added'}</p>
      <p className="text-sm text-gray-600 dark:text-gray-300">{new Date(run.startedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}</p>
      <UndoButton ctx={ctx} run={run} done={false} onUndone={onUndone} />
    </li>
  );
}

function UndoButton({ ctx, run, done, onUndone }: { ctx: ResearchContext; run: RunState; done: boolean; onUndone: () => void }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [kept, setKept] = useState<string[]>([]);
  if (done) return <p role="status" className="flex min-h-11 items-center text-[15px] text-gray-600 dark:text-gray-300">Undone.{kept.length > 0 && ` Kept because they have been changed since: ${kept.join(', ')}.`}</p>;
  const undo = async () => {
    setState('busy');
    try {
      setKept((await undoItem(ctx, run)).kept);
      setState('idle');
      onUndone();
    } catch {
      setState('failed');
    }
  };
  return <button type="button" onClick={() => void undo()} disabled={state === 'busy'} className="min-h-11 text-[15px] text-gray-600 underline-offset-4 hover:underline disabled:opacity-60 dark:text-gray-300">{state === 'busy' ? 'Undoing…' : state === 'failed' ? 'That did not work. Try again' : 'Undo'}</button>;
}
