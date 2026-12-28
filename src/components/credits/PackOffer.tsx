import { CREDIT_PACKS, formatUsd } from '@/lib/credits/config';

export const FULL_PACK = CREDIT_PACKS.find((p) => p.featured)!;
export const SMALL_PACKS = CREDIT_PACKS.filter((p) => !p.featured);

/** What each thing takes, as people see it charged: about 50 credits an ancestor, and so on (src/lib/intake/costs.ts). */
const COVERS = [
  { title: 'AI research', detail: 'Finds ancestors and checks each one against its source', about: '50 an ancestor' },
  { title: 'Letters, papers, and photos', detail: 'Read, translated, and matched to your family', about: '1 to 10 each' },
  { title: 'Photo restoration', detail: 'Repairs damage and can add color', about: '10 a photo' },
  { title: 'Narrated family books', detail: 'Each chapter read in a natural voice', about: '12 a chapter' },
  { title: 'Interviews', detail: 'Spoken memories written down', about: '1 a minute' },
  { title: 'Children’s storybooks', detail: 'Eight illustrated pages about an ancestor', about: '70 a book' },
];

/** Each sentence stays whole when the line breaks. */
export const Headline = () => <>{['Find them.', 'Hear them.', 'Pass it on.'].map((s) => <span key={s} className="inline-block whitespace-pre">{`${s} `}</span>)}</>;

export function Covers() {
  return (
    <ul>
      {COVERS.map((c) => (
        <li key={c.title} className="flex items-baseline justify-between gap-4 border-t border-gray-200 py-2.5 dark:border-gray-700">
          <span className="min-w-0">
            <span className="block font-medium text-gray-900 dark:text-gray-100">{c.title}</span>
            <span className="block text-sm text-gray-600 dark:text-gray-400">{c.detail}</span>
          </span>
          <span className="shrink-0 text-sm tabular-nums text-gray-600 dark:text-gray-300">about {c.about}</span>
        </li>
      ))}
    </ul>
  );
}

export const EXAMPLE = 'For example, 100 ancestors researched, 200 letters and photos read, 60 photos restored, 40 chapters narrated, 10 hours of interviews, and 10 storybooks.';

export const packName = (amountCents: number) => {
  const pack = CREDIT_PACKS.find((p) => p.amountCents === amountCents);
  return pack ? `${pack.credits.toLocaleString('en-US')} credits for ${formatUsd(pack.amountCents)}` : '';
};
