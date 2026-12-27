'use client';

import { useMemo } from 'react';
import Image from 'next/image';
import type { FeedItem, RunState } from '@/lib/research/journal';
import { sourceName } from '@/lib/research/drafts';
import { CONFIDENCE_LABEL } from '@/lib/research/plausibility';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import { isRenderableImageUrl } from '@/lib/utils/imageUrl';

const ICONS: Record<FeedItem['icon'], string> = {
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0',
  link: 'm9 12 2 2 4-5M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
  record: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5',
  photo: 'M4 6h16v13H4zM8.500 11a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3ZM5 18l5-5 3 3 3-3 4 4',
  story: 'M12 6c-2-1.500-5-2-8-2v14c3 0 6 .5 8 2 2-1.500 5-2 8-2V4c-3 0-6 .5-8 2ZM12 6v14',
  voyage: 'M4 15h16l-2.500 5h-11zM12 15V3M12 4l6 8h-6M12 6l-5 6h5',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5M12 8v.01',
};

const SHOWN = 80;

export function ResearchFeed({ run, index, running, onShowPerson }: { run: RunState; index: FamilyIndex; running: boolean; onShowPerson: (id: string) => void }) {
  // The journal grows in place, so its length is what changes.
  const added = run.adds.length;
  const adds = useMemo(() => new Map(run.adds.slice(0, added).map((a) => [a.id, a])), [run.adds, added]);
  const items = run.feed.slice(-SHOWN).reverse();
  if (items.length === 0) {
    return <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">{running ? 'The first finds will appear here.' : 'Nothing was added.'}</p>;
  }
  return (
    <ol className="space-y-1">
      {items.map((item, i) => {
        const person = item.personId ? index.byId.get(item.personId) : undefined;
        const add = item.icon === 'person' || item.icon === 'record' ? adds.get(item.personId ?? '') : undefined;
        const portrait = person && !person.isLiving && isRenderableImageUrl(person.profilePhotoUrl) ? person.profilePhotoUrl : null;
        return (
          <li key={`${item.at}-${run.feed.length - i}`} className="flex gap-3 rounded-xl py-2.5 motion-safe:animate-[rise_.35s_ease-out]">
            {portrait ? (
              <Image src={portrait} alt="" width={40} height={40} className="size-10 shrink-0 rounded-full object-cover object-top" />
            ) : (
              <span className={`grid size-10 shrink-0 place-items-center rounded-full ${item.icon === 'voyage' ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200' : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'}`}>
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={ICONS[item.icon]} /></svg>
              </span>
            )}
            <div className="min-w-0 flex-1 text-sm">
              {person ? (
                <button type="button" onClick={() => onShowPerson(person.id)} className="text-left text-gray-900 hover:underline dark:text-gray-100">{item.text}</button>
              ) : (
                <p className="text-gray-900 dark:text-gray-100">{item.text}</p>
              )}
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {[add?.life, item.source && sourceName(item.source), add && CONFIDENCE_LABEL[add.confidence]].filter(Boolean).join(' · ')}
              </p>
              {(item.why || item.url) && (
                <details className="mt-0.5 text-xs text-gray-600 dark:text-gray-300">
                  <summary className="w-fit cursor-pointer text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-100">Why</summary>
                  <p className="mt-1 leading-relaxed">
                    {item.why}{' '}
                    {item.url && <a href={item.url} target="_blank" rel="noreferrer" className="whitespace-nowrap text-emerald-700 underline dark:text-emerald-400">Open the source</a>}
                  </p>
                </details>
              )}
            </div>
          </li>
        );
      })}
      {run.feed.length > SHOWN && <li className="py-2 text-center text-xs text-gray-500">Showing the latest {SHOWN} of {run.feed.length.toLocaleString()} finds. Everyone added is in the tree.</li>}
    </ol>
  );
}
