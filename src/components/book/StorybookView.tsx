'use client';

/* eslint-disable @next/next/no-img-element -- the pages are also printed */
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { CreditsHint } from '@/components/credits/CreditsHint';
import { Button } from '@/components/ui/Button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { ConfirmModal } from '@/components/ui/Modal';
import { authFetch, readApi } from '@/lib/api/authFetch';
import { sentences, type Spoken } from '@/lib/book/book';
import { printPage } from '@/lib/book/print';
import { STORY_LABEL, type SavedStorybook, type StoryDraft } from '@/lib/book/storybook';
import { deleteStorybook, keepStorybook, loadStorybooks } from '@/lib/book/storybooks';
import { reading, useReadAloud } from '@/lib/book/useReadAloud';
import { MAX_CREDITS } from '@/lib/intake/costs';
import { neighborhood } from '@/lib/tree/familyIndex';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import { isTreatedAsLiving } from '@/lib/utils/personPrivacy';
import type { Person } from '@/lib/types';
import { ChoosePerson } from './ChoosePerson';
import { quiet, type FamilyWorkspace } from './FamilyPage';
import { ReadingBar } from './ReadingBar';

const big = 'min-h-14 text-lg';

export function StorybookView(w: FamilyWorkspace) {
  return <Suspense><Shelf {...w} /></Suspense>;
}

function Shelf(w: FamilyWorkspace) {
  const { treeId, index, canEdit, isOwner } = w;
  const router = useRouter();
  const bookId = useSearchParams()?.get('book');
  const [books, setBooks] = useState<SavedStorybook[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [removing, setRemoving] = useState(false);
  useEffect(() => {
    let current = true;
    loadStorybooks(treeId).then((found) => current && setBooks(found), () => current && setFailed(true));
    return () => { current = false; };
  }, [treeId]);
  const kept = useMemo(() => (books ?? []).filter((b) => index.byId.has(b.personId)), [books, index]);
  const open = kept.find((b) => b.id === bookId);
  if (failed) return <p role="alert" className="mt-10 text-lg text-red-800 dark:text-red-300">The storybooks could not be loaded. Check your connection, then try again.</p>;
  if (!books) return <div className="flex justify-center py-20"><LoadingSpinner size="lg" /></div>;
  if (open) {
    return (
      <>
        <Pages title={open.title} personName={open.personName} pages={open.pages.map((p) => ({ text: p.text, src: p.url }))} truths={open.truths} invented={open.invented} />
        <div className="mt-10 flex flex-wrap gap-5 print:hidden">
          <Link href={`/person/${open.personId}?tree=${treeId}`} className={`${quiet} inline-flex items-center`}>The real {open.personName}</Link>
          {isOwner && <button type="button" onClick={() => setRemoving(true)} className="min-h-11 text-[15px] text-gray-600 hover:underline dark:text-gray-400">Delete this storybook</button>}
        </div>
        <ConfirmModal isOpen={removing} onClose={() => setRemoving(false)} title="Delete this storybook?" message="The story and its pictures will be gone for everyone. This cannot be undone." confirmLabel="Delete" variant="danger" onConfirm={async () => { await deleteStorybook(treeId, open); setBooks((all) => (all ?? []).filter((b) => b.id !== open.id)); setRemoving(false); router.replace(`/tree/${treeId}/family`); }} />
      </>
    );
  }
  return (
    <>
      {canEdit ? <Maker {...w} onKept={(id) => { void loadStorybooks(treeId).then((found) => { setBooks(found); router.replace(`/tree/${treeId}/storybook?book=${id}`); }); }} /> : <h1 className="mt-6 text-5xl tracking-tight text-gray-900 dark:text-gray-100">Children’s storybooks</h1>}
      {kept.length > 0 && (
        <ul className="mt-12 border-t border-gray-200 dark:border-gray-700">
          {kept.map((b) => <li key={b.id} className="border-b border-gray-200 dark:border-gray-700"><Link href={`/tree/${treeId}/storybook?book=${b.id}`} className="flex min-h-16 items-center gap-4 py-3 font-serif text-2xl text-gray-900 hover:text-emerald-800 dark:text-gray-100 dark:hover:text-emerald-300">{b.pages[0]?.url && <img src={b.pages[0].url} alt="" className="h-14 w-20 rounded-lg object-cover" />}{b.title}</Link></li>)}
        </ul>
      )}
      {kept.length === 0 && !canEdit && <p className="mt-6 text-lg text-gray-700 dark:text-gray-300">There are none yet.</p>}
    </>
  );
}

async function draw(treeId: string, personId: string, draft: StoryDraft, i: number, first: Blob | null): Promise<{ blob?: Blob; error?: string; stop?: boolean }> {
  const form = new FormData();
  form.set('request', JSON.stringify({ action: 'picture', treeId, personId, scene: draft.pages[i].picture, look: draft.look }));
  if (first) form.set('file', first, 'page');
  try {
    const response = await authFetch('/api/ai/family', { method: 'POST', body: form });
    if (response.ok) return { blob: await response.blob() };
    const failure = await readApi(response);
    return { error: failure.ok ? 'A picture could not be drawn.' : failure.message, stop: response.status === 402 || response.status === 429 };
  } catch {
    return { error: 'A picture could not be drawn. Check your connection and try again.' };
  }
}

interface Picture { blob: Blob; url: string }

function Maker({ treeId, tree, userId, persons, index, getLifespanLabel, onKept }: FamilyWorkspace & { onKept: (id: string) => void }) {
  const [person, setPerson] = useState<Person | null>(null);
  const [draft, setDraft] = useState<StoryDraft | null>(null);
  const [pictures, setPictures] = useState<(Picture | null)[]>([]);
  const [busy, setBusy] = useState<'story' | 'pictures' | 'keeping' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const balance = useCreditsStore((s) => s.summary?.balance);
  const gone = useRef(false);
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);
  useEffect(() => {
    if (!draft) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [draft]);
  const past = useMemo(() => persons.filter((p) => !isTreatedAsLiving(p)), [persons]);
  const likely = useMemo(() => {
    const start = tree.rootPersonId && index.byId.has(tree.rootPersonId) ? tree.rootPersonId : persons[0]?.id;
    return start ? [...neighborhood(index, start, 60)].map((id) => index.byId.get(id)!).filter((p) => !isTreatedAsLiving(p)).slice(0, 6) : [];
  }, [index, persons, tree.rootPersonId]);
  const name = person ? `${person.firstName} ${person.lastName}`.trim() : '';

  const illustrate = async (story: StoryDraft, have: (Picture | null)[], personId: string) => {
    setBusy('pictures');
    setError(null);
    const all = [...have];
    let trouble: string | null = null;
    let stopped = false;
    const one = async (i: number, first: Blob | null) => {
      if (stopped || gone.current) return;
      const result = await draw(treeId, personId, story, i, first);
      if (result.blob) { all[i] = { blob: result.blob, url: URL.createObjectURL(result.blob) }; setPictures([...all]); }
      else { trouble = result.error ?? null; stopped ||= Boolean(result.stop); }
    };
    // The first picture sets how everyone looks; the rest are drawn to match it.
    if (!all[0]) await one(0, null);
    const missing = story.pages.map((_, i) => i).filter((i) => i > 0 && !all[i]);
    await Promise.all(Array.from({ length: 3 }, async () => { while (missing.length > 0) await one(missing.shift()!, all[0]?.blob ?? null); }));
    void useCreditsStore.getState().refresh();
    setError(trouble);
    setBusy(null);
  };

  const make = async () => {
    if (!person) return;
    setBusy('story');
    setError(null);
    try {
      const form = new FormData();
      form.set('request', JSON.stringify({ action: 'story', treeId, personId: person.id }));
      const result = await readApi<{ story: StoryDraft }>(await authFetch('/api/ai/family', { method: 'POST', body: form }));
      if (!result.ok) { setError(result.message); setBusy(null); return; }
      const empty = result.data.story.pages.map(() => null);
      setDraft(result.data.story);
      setPictures(empty);
      await illustrate(result.data.story, empty, person.id);
    } catch {
      setError('The story could not be written. Check your connection and try again.');
      setBusy(null);
    }
  };

  const keep = async () => {
    if (!draft || !person) return;
    setBusy('keeping');
    setError(null);
    try {
      onKept(await keepStorybook({ treeId, ownerId: tree.userId, userId }, { id: person.id, name }, draft, pictures.map((p) => p?.blob ?? null)));
    } catch {
      setError('The storybook could not be kept. Check your connection and try again.');
      setBusy(null);
    }
  };

  if (draft && person) {
    const missing = pictures.filter((p) => !p).length;
    return (
      <>
        <Pages title={draft.title} personName={name} pages={draft.pages.map((p, i) => ({ text: p.text, src: pictures[i]?.url ?? null }))} drawing={busy === 'pictures'} truths={draft.truths} invented={draft.invented}
          onText={busy ? undefined : (i, text) => setDraft({ ...draft, pages: draft.pages.map((p, j) => (j === i ? { ...p, text } : p)) })} />
        {error && <p role="alert" className="mt-8 text-lg text-red-800 dark:text-red-300">{error}</p>}
        {busy === null && missing > 0 && <CreditsHint need={missing * MAX_CREDITS.picture} className="mt-6 print:hidden" />}
        <div className="mt-8 flex flex-wrap items-center gap-3 print:hidden" aria-live="polite">
          {busy === 'pictures' ? <span className="flex items-center gap-3 text-lg text-gray-700 dark:text-gray-300"><LoadingSpinner size="sm" />Drawing, {draft.pages.length - missing} of {draft.pages.length} pictures done</span> : (
            <>
              <Button size="lg" className={big} disabled={busy !== null} onClick={() => void keep()}>{busy === 'keeping' ? 'Keeping…' : 'Keep this storybook'}</Button>
              {missing > 0 && <Button size="lg" variant="secondary" className={big} disabled={busy !== null} onClick={() => void illustrate(draft, pictures, person.id)}>Draw the missing {missing === 1 ? 'picture' : `${missing} pictures`}</Button>}
              <Button size="lg" variant="ghost" className={big} disabled={busy !== null} onClick={() => { setDraft(null); setPictures([]); setError(null); }}>Throw away</Button>
            </>
          )}
        </div>
      </>
    );
  }
  return (
    <>
      <h1 className="mt-6 text-5xl leading-tight tracking-tight text-balance text-gray-900 dark:text-gray-100">{person ? `A storybook about ${person.firstName}` : 'Make a children’s storybook'}</h1>
      <p className="mt-3 max-w-[54ch] text-lg leading-relaxed text-gray-700 dark:text-gray-300">Eight illustrated pages, made up around what the tree says about one ancestor. The last page tells which parts are true.</p>
      <div className="mt-7">
        {past.length === 0 ? <p className="text-lg text-gray-700 dark:text-gray-300">Storybooks are only made about people who have died, and there are none in this tree yet.</p> : !person ? <ChoosePerson likely={likely} persons={past} getLifespanLabel={getLifespanLabel} onChoose={(id) => setPerson(index.byId.get(id) ?? null)} /> : (
          <>
            {!busy && <CreditsHint need={MAX_CREDITS.story + 8 * MAX_CREDITS.picture} className="mb-6" />}
            <div className="flex flex-wrap items-center gap-4">
              <Button size="lg" className={big} disabled={busy !== null} onClick={() => void make()}>{busy ? 'Writing the story…' : 'Make the storybook'}</Button>
              {busy ? <LoadingSpinner size="sm" /> : <button type="button" onClick={() => { setPerson(null); setError(null); }} className={quiet}>Someone else</button>}
            </div>
            <p className="mt-4 max-w-[56ch] text-[15px] text-gray-600 dark:text-gray-400">What the tree says about {person.firstName} is sent to AI models; living relatives are left out. A whole book takes about 70 credits, never more than {MAX_CREDITS.story + 8 * MAX_CREDITS.picture}, and a few minutes.{balance !== undefined && ` You have ${balance.toLocaleString()}.`}</p>
          </>
        )}
        {error && <p role="alert" className="mt-4 text-lg text-red-800 dark:text-red-300">{error}</p>}
      </div>
    </>
  );
}

function Pages({ title, personName, pages, truths, invented, drawing, onText }: { title: string; personName: string; pages: { text: string; src: string | null }[]; truths: string[]; invented: string[]; drawing?: boolean; onText?: (i: number, text: string) => void }) {
  const voice = useReadAloud();
  const spoken: Spoken[] = [{ id: 'story-title', text: `${title}.` }, ...pages.flatMap((p, i) => sentences(p.text).map((text, j) => ({ id: `story-${i}-${j}`, text })))];
  const [editing, setEditing] = useState<number | null>(null);
  return (
    <article className="book mt-6">
      <header className="text-center print:flex print:min-h-[85vh] print:flex-col print:justify-center">
        <h1 id="story-title" className="text-5xl leading-tight tracking-tight text-balance text-gray-900 sm:text-6xl dark:text-gray-100"><span className={voice.current === 'story-title' ? reading : undefined}>{title}</span></h1>
        <p className="mt-4 font-serif text-xl text-gray-700 dark:text-gray-300">About {personName}</p>
        <p className="mx-auto mt-3 w-fit rounded-full bg-amber-100 px-4 py-1.5 text-[15px] font-medium text-amber-950 dark:bg-amber-900/50 dark:text-amber-100">{STORY_LABEL}</p>
        {!drawing && (
          <div className="mt-6 flex justify-center gap-3 print:hidden">
            {voice.supported && <Button size="lg" className={big} onClick={() => voice.read(spoken)}>Read to me</Button>}
            <Button size="lg" variant="secondary" className={big} onClick={() => { voice.stop(); void printPage(); }}>Print</Button>
          </div>
        )}
      </header>
      {pages.map((p, i) => (
        <section key={i} aria-label={`Page ${i + 1}`} className="mt-14 break-inside-avoid break-before-page print:mt-0">
          {p.src ? <img src={p.src} alt="" className="aspect-[4/3] w-full rounded-2xl object-cover" /> : <div className={`flex aspect-[4/3] w-full items-center justify-center rounded-2xl bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400 ${drawing ? 'motion-safe:animate-pulse' : ''}`}>{drawing ? 'Drawing…' : 'No picture'}</div>}
          {editing === i && onText ? (
            <textarea autoFocus value={p.text} maxLength={600} rows={4} onChange={(e) => onText(i, e.target.value)} onBlur={() => setEditing(null)} aria-label={`Words on page ${i + 1}`} className="mt-5 w-full rounded-2xl border border-gray-300 bg-white p-4 font-serif text-2xl leading-relaxed text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100" />
          ) : (
            <p className="mt-5 font-serif text-2xl leading-relaxed text-pretty text-gray-900 sm:text-[1.7rem] dark:text-gray-100">{sentences(p.text).map((s, j) => <span key={j}><span id={`story-${i}-${j}`} className={voice.current === `story-${i}-${j}` ? reading : undefined}>{s}</span>{' '}</span>)}</p>
          )}
          {onText && editing !== i && <button type="button" onClick={() => setEditing(i)} className={`${quiet} print:hidden`}>Change the words</button>}
        </section>
      ))}
      <section className="mt-16 rounded-2xl bg-gray-100 p-6 break-before-page print:mt-0 print:bg-transparent dark:bg-gray-800">
        <h2 className="text-3xl text-gray-900 dark:text-gray-100">What is true?</h2>
        {truths.length > 0 ? <ul className="mt-3 list-disc space-y-1.5 pl-6 font-serif text-xl leading-relaxed text-gray-900 dark:text-gray-100">{truths.map((t) => <li key={t}>{t}</li>)}</ul> : <p className="mt-3 font-serif text-xl text-gray-900 dark:text-gray-100">{personName} was a real person in your family.</p>}
        <p className="mt-4 text-[17px] leading-relaxed text-gray-700 dark:text-gray-300">Everything else is made up{invented.length > 0 && `, including ${invented.slice(0, 6).join(', ')}`}. Nobody knows what {personName.split(' ')[0]} really looked like in these pictures.</p>
      </section>
      <ReadingBar voice={voice} />
    </article>
  );
}
