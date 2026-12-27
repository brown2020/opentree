'use client';

import { useState } from 'react';
import { lifeStoryToText, type LifeStory } from '@/lib/person/lifeStory';
import type { SourceGroup } from '@/lib/person/lifeEvents';

interface LifeStoryCardProps {
  story: LifeStory;
  sources: SourceGroup[];
  bio?: string | null;
}

/** "From Wikipedia, CC BY-SA 4.0: https://…" at the end of a biography becomes a link. */
function splitCredit(bio: string) {
  const match = /\n*From ([^\n]+?): (https:\/\/\S+)\s*$/.exec(bio);
  return match ? { text: bio.slice(0, match.index).trim(), credit: { label: match[1], url: match[2] } } : { text: bio.trim(), credit: null };
}

/**
 * The biography, if there is one, and the generated life sketch. Footnote
 * numbers match the Sources list below, and gaps are shown openly so readers
 * know what the tree does not say.
 */
export function LifeStoryCard({ story, sources, bio }: LifeStoryCardProps) {
  const [copied, setCopied] = useState(false);
  if (story.paragraphs.length === 0 && !bio) return null;
  const about = bio ? splitCredit(bio) : null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(lifeStoryToText(story, sources));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section aria-labelledby="story-heading">
      <h2 id="story-heading" className="text-3xl tracking-tight text-gray-900 dark:text-gray-100">Life story</h2>
      {about?.text && (
        <div className="mt-4 max-w-[62ch]">
          <p className="font-serif text-xl leading-relaxed whitespace-pre-wrap text-gray-900 dark:text-gray-100">{about.text}</p>
          {about.credit && (
            <p className="mt-2 text-xs text-gray-600 dark:text-gray-400">
              From <a href={about.credit.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-gray-900 dark:hover:text-gray-100">{about.credit.label}</a>
            </p>
          )}
        </div>
      )}
      <div className={`max-w-[62ch] space-y-3 font-serif text-[17px] leading-relaxed text-gray-800 dark:text-gray-200 ${about?.text ? 'mt-6 border-t border-gray-200 pt-6 dark:border-gray-700' : 'mt-4'}`}>
        {story.paragraphs.map((para, i) => (
          <p key={i}>
            {para.map((s, j) => (
              <span key={j}>
                {s.text}
                {s.refs.length > 0 && (
                  <sup className="ml-0.5 font-sans text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                    {s.refs.map((n, k) => (
                      <span key={n}>
                        {k > 0 && ','}
                        <a href="#sources-heading" className="hover:underline" aria-label={`Source ${n}`}>{n}</a>
                      </span>
                    ))}
                  </sup>
                )}{' '}
              </span>
            ))}
          </p>
        ))}
      </div>
      <p className="mt-4 max-w-[62ch] text-xs leading-relaxed text-gray-600 dark:text-gray-400">
        {about?.text ? 'The second part is written' : 'Written'} only from the facts in this tree. Numbers point to the sources below.
        {story.gaps.length > 0 && ` Not yet in the tree: ${story.gaps.join(', ')}.`}{' '}
        <button type="button" onClick={copy} className="font-medium text-emerald-800 hover:underline dark:text-emerald-300">{copied ? 'Copied' : 'Copy text'}</button>
      </p>
    </section>
  );
}
