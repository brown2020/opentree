/* eslint-disable @next/next/no-img-element -- printed pages need the pictures themselves, not a size chosen for the screen */
import type { Chapter } from '@/lib/book/book';
import { sentences, spokenChapter } from '@/lib/book/book';
import { reading, type ReadAloud } from '@/lib/book/useReadAloud';
import type { Photo } from '@/lib/types';
import { NaturalVoice } from './NaturalVoice';

interface BookChapterProps { treeId: string; chapter: Chapter; part: string; portrait: string | null; photos: Photo[]; voice: ReadAloud; canNarrate: boolean }

export function BookChapter({ treeId, chapter: c, part, portrait, photos, voice, canNarrate }: BookChapterProps) {
  const face = portrait ?? photos.find((p) => p.isProfilePhoto)?.url ?? photos[0]?.url ?? null;
  const others = photos.filter((p) => p.url !== face).slice(0, 3);
  const mark = (id: string) => (voice.current === id ? reading : undefined);
  const nothing = c.about.length === 0 && c.story.paragraphs.length === 0;
  const spoken = spokenChapter(c);
  // On paper, a life told in a few lines shares its page with the next one.
  const ownPage = face !== null || spoken.reduce((n, s) => n + s.text.length, 0) > 700;
  return (
    <article id={`p-${c.id}`} className={`mt-24 scroll-mt-4 ${ownPage ? 'break-before-page print:mt-0' : 'print:mt-14 print:break-inside-avoid'}`}>
      <p className="font-serif text-lg text-gray-600 dark:text-gray-400">{part}</p>
      <div className="mt-1 flex flex-col-reverse gap-6 sm:flex-row sm:items-start sm:justify-between print:flex-row print:justify-between">
        <div>
          <h2 id={`${c.id}-name`} className="text-4xl leading-tight tracking-tight text-balance text-gray-900 dark:text-gray-100"><span className={mark(`${c.id}-name`)}>{c.name}</span></h2>
          <p className="mt-2 font-serif text-xl text-gray-700 dark:text-gray-300">{c.life}{c.maiden && c.maiden !== 'Unknown' && !c.name.endsWith(c.maiden) && `${c.life ? ', ' : ''}born ${c.maiden}`}</p>
          {!nothing && voice.supported && <button type="button" onClick={() => voice.read(spoken)} className="mt-4 min-h-12 rounded-lg bg-gray-100 px-6 text-[17px] font-semibold text-gray-900 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700 print:hidden">Listen</button>}
        </div>
        {face && <img src={face} alt={c.name} loading="lazy" className="max-h-80 max-w-full self-start rounded-xl sm:w-56 sm:shrink-0 print:max-h-[7cm] print:w-[5cm]" />}
      </div>
      <div className="mt-7 max-w-[62ch] space-y-5 font-serif text-xl leading-relaxed text-gray-900 print:max-w-none print:text-[12pt] dark:text-gray-100">
        {c.about.map((p, i) => <p key={i} className="whitespace-pre-wrap">{sentences(p).map((s, j) => <span key={j}><span id={`${c.id}-about-${i}-${j}`} className={mark(`${c.id}-about-${i}-${j}`)}>{s}</span>{' '}</span>)}</p>)}
        {c.credit && <p className="font-sans text-sm text-gray-600 dark:text-gray-400">From <a href={c.credit.url} target="_blank" rel="noopener noreferrer" className="underline">{c.credit.label}</a></p>}
        {c.story.paragraphs.map((p, i) => (
          <p key={`s${i}`}>
            {p.map((s, j) => (
              <span key={j}>
                <span id={`${c.id}-story-${i}-${j}`} className={mark(`${c.id}-story-${i}-${j}`)}>{s.text}</span>
                {s.refs.length > 0 && <sup className="ml-0.5 font-sans text-[11px] text-gray-600 dark:text-gray-400">{s.refs.join(',')}</sup>}{' '}
              </span>
            ))}
          </p>
        ))}
        {nothing && <p className="text-gray-600 dark:text-gray-400">Little is known about {c.name.split(' ')[0]} yet.</p>}
      </div>
      {others.length > 0 && (
        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 print:grid-cols-3">
          {others.map((p) => <figure key={p.id} className="break-inside-avoid"><img src={p.url} alt={p.caption ?? `Photo of ${c.name}`} loading="lazy" className="aspect-[4/3] w-full rounded-lg object-cover" />{p.caption && <figcaption className="mt-1.5 text-sm text-gray-600 dark:text-gray-400">{p.caption}</figcaption>}</figure>)}
        </div>
      )}
      {c.sources.length > 0 && (
        <details open className="mt-8 max-w-[62ch] text-sm leading-relaxed text-gray-600 print:max-w-none print:text-[8.5pt] dark:text-gray-400">
          <summary className="min-h-8 cursor-pointer font-medium">Sources</summary>
          <ol className="mt-1 list-decimal space-y-0.5 pl-6">{c.sources.map((s) => <li key={s.key} className="break-words">{s.title}{s.citations[0]?.page && `, ${s.citations[0].page}`}</li>)}</ol>
        </details>
      )}
      {canNarrate && !nothing && <NaturalVoice treeId={treeId} personId={c.id} name={c.name} text={spoken.map((s) => s.text).join(' ')} onPlay={voice.stop} />}
    </article>
  );
}
