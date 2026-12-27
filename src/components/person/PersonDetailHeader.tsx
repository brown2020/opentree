'use client';

import type { UiCtx } from '@/lib/types/uiCtx';

import Link from 'next/link';
import Image from 'next/image';
import { isRenderableImageUrl } from '@/lib/utils/imageUrl';
import { format } from 'date-fns';
import { displayGedcomDateString } from '@/lib/gedcom/date';
import { shortPlace } from '@/lib/tree/familyMap';

const action = 'inline-flex items-center rounded-full border border-gray-300 px-4 py-2 text-sm font-medium text-gray-800 transition-colors hover:bg-white dark:border-gray-600 dark:text-gray-100 dark:hover:bg-gray-800';

export function PersonDetailHeader({ ctx }: { ctx: UiCtx }) {
  const {
    treeId, tree, person, personId, displayPerson, birthDate, deathDate, computedAge,
    initials, tabs, activeTab, setActiveTab, setRelModalOpen, genealogy, canEdit, homeRelation, deleteDialog,
  } = ctx;
  const showDate = (date: Date | null, text?: string | null) =>
    text ? displayGedcomDateString(text) : date ? format(date, 'MMMM d, yyyy') : '';
  const line = (verb: string, date: string, place?: string | null) =>
    date || place ? `${verb} ${[date, place && `in ${shortPlace(place)}`].filter(Boolean).join(' ')}` : null;
  const born = line('Born', showDate(birthDate, displayPerson.birthDateText), displayPerson.birthPlace);
  const died = person.isLiving ? null : line('Died', showDate(deathDate, displayPerson.deathDateText), displayPerson.deathPlace);
  const altNames: string[] = displayPerson.altNames ?? [];
  const tags: string[] = genealogy?.tags ?? [];
  const name = [displayPerson.firstName, displayPerson.middleName, displayPerson.lastName].filter(Boolean).join(' ');
  return (
    <>
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href={`/tree/${treeId}`} className="font-medium text-emerald-800 hover:underline dark:text-emerald-300">
          <span aria-hidden>← </span>{tree?.name || 'Tree'}
        </Link>
      </nav>

      <div className="mt-6 mb-8 flex flex-col gap-6 sm:flex-row sm:items-end sm:gap-9">
        {isRenderableImageUrl(displayPerson.profilePhotoUrl) ? (
          <Image
            src={displayPerson.profilePhotoUrl}
            alt={`Portrait of ${name}`}
            width={384}
            height={480}
            priority
            className="aspect-[4/5] w-36 shrink-0 rounded-3xl object-cover object-[50%_18%] shadow-lg sm:w-48"
          />
        ) : (
          <div aria-hidden className="grid aspect-[4/5] w-28 shrink-0 place-items-center rounded-3xl bg-[#e7e8dc] font-serif text-5xl text-[#576047] italic sm:w-40 dark:bg-[#3a4036] dark:text-[#c9d0bb]">
            {initials}
          </div>
        )}

        <div className="min-w-0 flex-1">
          {homeRelation?.related && (
            <p className="mb-2 text-[15px] text-emerald-800 dark:text-emerald-300">
              {homeRelation.label} of{' '}
              <Link href={`/person/${homeRelation.homeId}?tree=${treeId}`} className="underline decoration-emerald-600/40 underline-offset-2 hover:decoration-current">
                {homeRelation.homeName}
              </Link>
            </p>
          )}
          <h1 className="font-serif text-4xl leading-[1.05] tracking-tight text-gray-900 sm:text-6xl dark:text-gray-100">
            {name}
            {displayPerson.maidenName && <span className="block text-2xl text-gray-600 sm:text-3xl dark:text-gray-300">née {displayPerson.maidenName}</span>}
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-gray-700 dark:text-gray-200">
            {born && <span className="block">{born}</span>}
            {died && <span className="block">{died}{computedAge !== null && `, aged ${computedAge}`}</span>}
            {displayPerson.isLiving && <span className="block">Living{computedAge !== null && `, age ${computedAge}`}</span>}
            {altNames.length > 0 && <span className="block text-sm text-gray-600 dark:text-gray-400">Also known as {altNames.join(', ')}</span>}
            {tags.length > 0 && <span className="block text-sm text-gray-600 dark:text-gray-400">{tags.join(', ')}</span>}
          </p>
          {canEdit && (
            <div className="mt-5 flex flex-wrap gap-2">
              <Link href={`/person/${personId}/edit?tree=${treeId}`} className={action}>Edit</Link>
              <button type="button" onClick={() => setRelModalOpen(true)} className={action}>Add Relationship</button>
              <button type="button" onClick={() => deleteDialog.request(person)} className={`${action} border-transparent text-red-700 dark:border-transparent dark:text-red-300`}>Delete Person</button>
            </div>
          )}
        </div>
      </div>

      <nav className="mb-10 flex gap-7 overflow-x-auto border-b border-gray-200 dark:border-gray-700" aria-label="Person sections">
        {tabs.map((tab: UiCtx) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            aria-current={activeTab === tab.key ? 'page' : undefined}
            className={`-mb-px shrink-0 border-b-2 pt-1 pb-3 text-[15px] font-medium transition-colors ${
              activeTab === tab.key
                ? 'border-emerald-700 text-gray-900 dark:border-emerald-400 dark:text-gray-100'
                : 'border-transparent text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>
    </>
  );
}
