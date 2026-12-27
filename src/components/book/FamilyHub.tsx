'use client';

/* eslint-disable @next/next/no-img-element -- small covers of pictures the family already has */
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import type { SavedStorybook } from '@/lib/book/storybook';
import { loadStorybooks } from '@/lib/book/storybooks';
import type { FamilyWorkspace } from './FamilyPage';

const Choice = ({ href, title, children }: { href: string; title: string; children: ReactNode }) => (
  <Link href={href} className="group block border-t border-gray-200 py-7 dark:border-gray-700">
    <h2 className="text-3xl tracking-tight text-gray-900 group-hover:text-emerald-800 dark:text-gray-100 dark:group-hover:text-emerald-300">{title} <span aria-hidden className="text-gray-400 transition-transform group-hover:translate-x-1 motion-safe:inline-block">→</span></h2>
    <p className="mt-2 max-w-[52ch] text-lg leading-relaxed text-gray-700 dark:text-gray-300">{children}</p>
  </Link>
);

/** Where a grandmother with a phone should start. */
export function FamilyHub({ treeId, tree, index, canEdit }: FamilyWorkspace) {
  const [books, setBooks] = useState<SavedStorybook[]>([]);
  useEffect(() => {
    let current = true;
    loadStorybooks(treeId).then((found) => current && setBooks(found), () => undefined);
    return () => { current = false; };
  }, [treeId]);
  const kept = books.filter((b) => index.byId.has(b.personId));
  return (
    <>
      <h1 className="mt-6 mb-10 text-5xl leading-tight tracking-tight text-balance text-gray-900 dark:text-gray-100">{tree.name}</h1>
      <Choice href={`/tree/${treeId}/book`} title="Family book">The lives in this tree, one after another, to read, listen to, or print.</Choice>
      {canEdit && <Choice href={`/tree/${treeId}/ask`} title="Ask a relative">Questions made for one person, about what the tree does not know yet. Record the answers, or take them along on paper.</Choice>}
      {(canEdit || kept.length > 0) && (
        <Choice href={`/tree/${treeId}/storybook`} title="Children’s storybooks">Picture books made up around a real ancestor.</Choice>
      )}
      {kept.length > 0 && (
        <ul className="grid grid-cols-2 gap-5 sm:grid-cols-3">
          {kept.map((b) => (
            <li key={b.id}>
              <Link href={`/tree/${treeId}/storybook?book=${b.id}`} className="group block">
                {b.pages[0]?.url && <img src={b.pages[0].url} alt="" loading="lazy" className="aspect-[4/3] w-full rounded-xl object-cover" />}
                <span className="mt-2 block font-serif text-lg leading-snug text-gray-900 group-hover:underline dark:text-gray-100">{b.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
