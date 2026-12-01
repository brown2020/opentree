'use client';

import { useState } from 'react';
import { lifeStoryToText, type LifeStory } from '@/lib/person/lifeStory';
import type { SourceGroup } from '@/lib/person/lifeEvents';

interface LifeStoryCardProps {
  story: LifeStory;
  sources: SourceGroup[];
}

/**
 * The generated life sketch. Footnote numbers match the Sources list below,
 * and gaps are shown openly so readers know what the tree does not say.
 */
export function LifeStoryCard({ story, sources }: LifeStoryCardProps) {
  const [copied, setCopied] = useState(false);
  if (story.paragraphs.length === 0) return null;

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
    <section
      className="relative overflow-hidden rounded-xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-white p-6 dark:border-emerald-900 dark:from-emerald-950/40 dark:via-gray-800 dark:to-gray-800"
      aria-labelledby="story-heading"
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 id="story-heading" className="text-lg font-semibold text-gray-900 dark:text-gray-100">Life story</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Written only from the facts and sources in this tree. Numbers refer to the Sources list.
          </p>
        </div>
        <button
          type="button"
          onClick={copy}
          className="shrink-0 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-gray-800 dark:text-emerald-300 dark:hover:bg-emerald-900/30"
        >
          {copied ? 'Copied' : 'Copy text'}
        </button>
      </div>
      <div className="space-y-3 font-serif text-[15px] leading-relaxed text-gray-800 dark:text-gray-200">
        {story.paragraphs.map((para, i) => (
          <p key={i}>
            {para.map((s, j) => (
              <span key={j}>
                {s.text}
                {s.refs.length > 0 && (
                  <sup className="ml-0.5 font-sans text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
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
      {story.gaps.length > 0 && (
        <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">
          Not yet in the tree: {story.gaps.join(', ')}. Add them and the story updates.
        </p>
      )}
    </section>
  );
}
