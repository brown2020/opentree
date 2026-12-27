'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { PersonPicker } from '@/components/intake/PersonPicker';
import { Button } from '@/components/ui/Button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { bookEntries, bookIndex, bookParts, buildChapter, spokenChapter } from '@/lib/book/book';
import { loadChapterDetails } from '@/lib/book/details';
import { printPage } from '@/lib/book/print';
import { useReadAloud } from '@/lib/book/useReadAloud';
import { isTreatedAsLiving } from '@/lib/utils/personPrivacy';
import { BookChapter } from './BookChapter';
import type { FamilyWorkspace } from './FamilyPage';
import { ReadingBar } from './ReadingBar';

export function BookView({ treeId, tree, persons, relationships, index, canEdit, getLifespanLabel }: FamilyWorkspace) {
  const [homeId, setHomeId] = useState(() => (tree.rootPersonId && index.byId.has(tree.rootPersonId) ? tree.rootPersonId : persons[0]?.id ?? ''));
  const [generations, setGenerations] = useState(4);
  const [withLiving, setWithLiving] = useState(false);
  const [everyone, setEveryone] = useState(true);
  const [details, setDetails] = useState<{ key: string; value: Awaited<ReturnType<typeof loadChapterDetails>> | null } | null>(null);
  const voice = useReadAloud();

  const shown = useMemo(() => bookIndex(persons, relationships, withLiving && canEdit), [persons, relationships, withLiving, canEdit]);
  const parts = useMemo(() => bookParts(index, shown, homeId, generations), [index, shown, homeId, generations]);
  const entries = useMemo(() => bookEntries(shown), [shown]);
  const living = useMemo(() => persons.filter((p) => isTreatedAsLiving(p)).length, [persons]);
  const ids = useMemo(() => parts.flatMap((p) => p.personIds), [parts]);
  const key = ids.join(' ');
  useEffect(() => {
    let current = true;
    loadChapterDetails(treeId, key ? key.split(' ') : []).then((value) => current && setDetails({ key, value }), () => current && setDetails({ key, value: null }));
    return () => { current = false; };
  }, [treeId, key]);
  const ready = details?.key === key;
  const chapters = useMemo(() => {
    const d = ready ? details?.value : null;
    return d ? new Map(ids.map((id) => [id, buildChapter(shown.byId.get(id)!, d.genealogy.get(id) ?? null, shown)])) : null;
  }, [ready, details, ids, shown]);

  if (entries.length === 0) {
    return <p className="mt-10 text-lg text-gray-700 dark:text-gray-300">{persons.length === 0 ? 'The book fills itself as people are added to the tree.' : 'Everyone in this tree may be living, so there is nothing to put in the book yet.'}</p>;
  }
  const years = entries.map((e) => /\d{4}/.exec(e.life)?.[0]).filter((y): y is string => Boolean(y)).map(Number);
  const home = index.byId.get(homeId);
  const start = () => { voice.stop(); };

  return (
    <article className="book">
      <header className="flex min-h-[52vh] flex-col items-center justify-center text-center print:min-h-[90vh]">
        <h1 className="text-5xl leading-tight tracking-tight text-balance text-gray-900 sm:text-6xl dark:text-gray-100">{tree.name}</h1>
        <p className="mt-5 font-serif text-xl text-gray-700 dark:text-gray-300">{entries.length.toLocaleString()} {entries.length === 1 ? 'life' : 'lives'}{years.length > 1 && `, ${Math.min(...years)} to ${Math.max(...years)}`}</p>
        <div className="mt-9 flex flex-wrap items-center justify-center gap-3 print:hidden">
          {voice.supported && <Button size="lg" className="min-h-14 text-lg" disabled={!chapters} onClick={() => chapters && voice.read([...chapters.values()].flatMap(spokenChapter))}>Listen</Button>}
          <Button size="lg" variant="secondary" className="min-h-14 text-lg" disabled={!chapters} onClick={() => { voice.stop(); void printPage(); }}>Print or save as PDF</Button>
        </div>
        <details className="mt-6 w-full max-w-md text-left text-[17px] text-gray-800 dark:text-gray-200 print:hidden">
          <summary className="min-h-11 cursor-pointer text-center text-[15px] font-medium text-emerald-700 dark:text-emerald-400">Choose what is in it</summary>
          <div className="mt-3 space-y-4 rounded-2xl bg-gray-100 p-5 dark:bg-gray-800">
            <label className="flex items-center justify-between gap-4">Generations back
              <select value={generations} onChange={(e) => { start(); setGenerations(Number(e.target.value)); }} className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 dark:border-gray-600 dark:bg-gray-700">
                {[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n}>{n}</option>)}
              </select>
            </label>
            <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} className="size-5 accent-emerald-700" />Everyone, from A to Z</label>
            {canEdit && living > 0 && <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={withLiving} onChange={(e) => { start(); setWithLiving(e.target.checked); }} className="size-5 accent-emerald-700" />Living relatives, with their details</label>}
            <p>Starts from {home ? `${home.firstName} ${home.lastName}`.trim() : 'nobody yet'}. <PersonPicker label="Someone else" persons={persons} getLifespanLabel={getLifespanLabel} onChoose={(id) => { start(); setHomeId(id); }} /></p>
          </div>
        </details>
        {living > 0 && !(withLiving && canEdit) && <p className="mt-3 text-[15px] text-gray-600 dark:text-gray-400">{living === 1 ? 'One person who may be living is' : `${living} people who may be living are`} left out.</p>}
      </header>

      {ready && !chapters && <p role="alert" className="text-center text-lg text-red-800 dark:text-red-300">The chapters could not be loaded. Check your connection, then open the book again.</p>}
      {!ready && <div className="flex justify-center py-16"><LoadingSpinner size="lg" /></div>}
      {chapters && (
        <>
          <nav aria-label="Contents" className="break-before-page">
            <h2 className="text-3xl text-gray-900 dark:text-gray-100">Contents</h2>
            {parts.map((part) => (
              <div key={part.title} className="mt-6 break-inside-avoid">
                <h3 className="font-serif text-lg text-gray-600 dark:text-gray-400">{part.title}</h3>
                <ul className="mt-1">
                  {part.personIds.map((id) => {
                    const c = chapters.get(id)!;
                    return <li key={id}><a href={`#p-${id}`} className="flex min-h-11 items-baseline justify-between gap-4 py-2 font-serif text-xl text-gray-900 hover:text-emerald-800 print:min-h-0 print:py-0.5 dark:text-gray-100 dark:hover:text-emerald-300"><span>{c.name}</span><span className="shrink-0 text-base text-gray-600 tabular-nums dark:text-gray-400">{c.life}</span></a></li>;
                  })}
                </ul>
              </div>
            ))}
            {everyone && <a href="#everyone" className="mt-6 flex min-h-11 items-center font-serif text-xl text-gray-900 hover:text-emerald-800 dark:text-gray-100 dark:hover:text-emerald-300">Everyone, from A to Z</a>}
          </nav>
          {parts.map((part) => (
            <section key={part.title} aria-label={part.title} className="first-of-type:break-before-page">
              {part.personIds.map((id) => <BookChapter key={id} treeId={treeId} chapter={chapters.get(id)!} part={part.title} portrait={shown.byId.get(id)?.profilePhotoUrl ?? null} photos={details?.value?.photos.get(id) ?? []} voice={voice} canNarrate={canEdit && !isTreatedAsLiving(shown.byId.get(id)!)} />)}
            </section>
          ))}
        </>
      )}
      {everyone && chapters && (
        <section id="everyone" className="mt-24 break-before-page scroll-mt-4 print:mt-0">
          <h2 className="text-3xl text-gray-900 dark:text-gray-100">Everyone, from A to Z</h2>
          <div className="mt-8 gap-10 sm:columns-2 print:columns-2 print:text-[10pt]">
            {entries.map((e) => (
              <div key={e.id} className="mb-5 break-inside-avoid">
                <h3 className="font-serif text-lg font-medium text-gray-900 dark:text-gray-100">
                  {chapters.has(e.id) ? <a href={`#p-${e.id}`} className="hover:underline">{e.sortName}</a> : <Link href={`/person/${e.id}?tree=${treeId}`} prefetch={false} className="hover:underline">{e.sortName}</Link>}
                  {e.life && <span className="ml-2 text-base font-normal text-gray-600 dark:text-gray-400">{e.life}</span>}
                </h3>
                <p className="text-[15px] leading-relaxed text-gray-700 print:text-[9.5pt] dark:text-gray-300">{e.lines.join(' ')}</p>
              </div>
            ))}
          </div>
        </section>
      )}
      <ReadingBar voice={voice} />
    </article>
  );
}
