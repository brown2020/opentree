'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { PersonFamilyPanel } from '@/components/person/PersonFamilyPanel';
import { PersonNotes, PersonSources } from '@/components/person/PersonSourcesMedia';
import { useDocuments } from '@/lib/hooks/useDocuments';
import { usePersonGenealogy } from '@/lib/hooks/usePersonGenealogy';
import { usePhotos } from '@/lib/hooks/usePhotos';
import { useTimeline } from '@/lib/hooks/useTimeline';
import { buildLifeEvents, collectSources } from '@/lib/person/lifeEvents';
import { buildLifeStory } from '@/lib/person/lifeStory';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import type { Person, Tree } from '@/lib/types';
import { isRenderableImageUrl } from '@/lib/utils/imageUrl';
import styles from './fan.module.css';

interface DrawerProps {
  person: Person;
  tree: Tree;
  index: FamilyIndex;
  relationship: string;
  getLifespanLabel: (person: Person) => string;
  canViewFull: (person: Person) => boolean;
  canEdit: boolean;
  onClose: () => void;
  onCenter: () => void;
  onSetHome: () => void;
  onLink: () => void;
  onDelete: () => void;
}

export function FanPersonDrawer(props: DrawerProps) {
  const {
    person,
    tree,
    index,
    relationship,
    canEdit,
    canViewFull,
    getLifespanLabel,
    onClose,
    onCenter,
    onSetHome,
    onLink,
    onDelete,
  } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const profile = `/person/${person.id}?tree=${tree.id}`;
  const full = canViewFull(person);
  const [tab, setTab] = useState(full ? 'Story' : 'Family');
  const name = [person.firstName, person.middleName, person.lastName].filter(Boolean).join(' ');

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className={styles.drawer}
      aria-label={name}
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="min-h-full p-5 sm:p-7">
        <div className="mb-4 flex items-center justify-end gap-2">
          <Link className="mr-auto text-sm hover:underline" href={profile}>
            View profile ↗
          </Link>
          {canEdit && (
            <details className="relative">
              <summary
                className="grid size-9 cursor-pointer list-none place-items-center rounded-full bg-black/5 dark:bg-white/10"
                aria-label="More actions"
              >
                •••
              </summary>
              <div className="absolute right-0 z-10 mt-1 grid w-48 rounded-xl bg-white p-2 text-sm shadow-lg dark:bg-stone-800">
                {full && (
                  <Link href={`${profile}&tab=assistant`} className="rounded-lg p-2 hover:bg-black/5">
                    AI research assistant ↗
                  </Link>
                )}
                {tree.rootPersonId !== person.id && (
                  <button type="button" onClick={onSetHome} className="rounded-lg p-2 text-left hover:bg-black/5">
                    Set as home person
                  </button>
                )}
                <button
                  type="button"
                  onClick={onDelete}
                  className="rounded-lg p-2 text-left text-red-600 hover:bg-black/5 dark:text-red-300"
                >
                  Delete person
                </button>
              </div>
            </details>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close person details"
            className="size-9 rounded-full bg-black/5 text-xl dark:bg-white/10"
          >
            ×
          </button>
        </div>
        <div className="flex items-center gap-4">
          {full && isRenderableImageUrl(person.profilePhotoUrl) ? (
            <Image
              width={80}
              height={80}
              alt=""
              src={person.profilePhotoUrl}
              className="size-20 rounded-full object-cover"
            />
          ) : (
            <div className="grid size-20 shrink-0 place-items-center rounded-full bg-[#e7e8dc] font-serif text-3xl text-[#576047] italic">
              {person.firstName[0]}
              {person.lastName[0]}
            </div>
          )}
          <div>
            <h2 className="font-serif text-3xl tracking-tight">{name}</h2>
            <p className="mt-1 text-sm opacity-75">
              {[relationship, getLifespanLabel(person)].filter(Boolean).join(' · ')}
            </p>
          </div>
        </div>
        <div className="my-5 flex gap-2 text-center text-sm font-medium">
          <button
            type="button"
            onClick={onCenter}
            className="flex-1 rounded-full bg-stone-900 py-3 text-white dark:bg-white dark:text-stone-900"
          >
            Show in tree
          </button>
          {canEdit && (
            <Link
              href={`/person/${person.id}/edit?tree=${tree.id}`}
              className="flex-1 rounded-full bg-black/5 py-3 dark:bg-white/10"
            >
              Edit
            </Link>
          )}
        </div>
        {full ? (
          <nav aria-label="Person details" className="mb-5 flex rounded-full bg-black/5 p-1 text-sm dark:bg-white/10">
            {['Story', 'Family', 'Sources', 'Notes'].map((label) => (
              <button
                type="button"
                key={label}
                onClick={() => setTab(label)}
                aria-pressed={tab === label}
                className="flex-1 rounded-full py-2 aria-pressed:bg-white aria-pressed:shadow-sm dark:aria-pressed:bg-stone-700"
              >
                {label}
              </button>
            ))}
          </nav>
        ) : (
          <p className="mb-4 text-sm">This living person’s details are private.</p>
        )}
        {tab === 'Family' || !full ? (
          <PersonFamilyPanel
            personId={person.id}
            treeId={tree.id}
            index={index}
            canViewFull={canViewFull}
            getLifespanLabel={getLifespanLabel}
            onAddRelationship={canEdit ? onLink : undefined}
          />
        ) : (
          <PersonRecords
            person={person}
            index={index}
            tree={tree}
            canViewFull={canViewFull}
            tab={tab}
            onSources={() => setTab('Sources')}
          />
        )}
      </div>
    </dialog>
  );
}

/** Only mounted after the same living-person check used by the full profile. */
function PersonRecords({
  person,
  index,
  tree,
  canViewFull,
  tab,
  onSources,
}: Pick<DrawerProps, 'person' | 'index' | 'tree' | 'canViewFull'> & {
  tab: string;
  onSources: () => void;
}) {
  const { genealogy, loading } = usePersonGenealogy(tree.id, person.id, true);
  const { events: manualEvents, loading: loadingEvents, error } = useTimeline(tree.id, person.id);
  if (loading || loadingEvents) return <p role="status">Loading records…</p>;
  if (tab === 'Notes') return <PersonNotes bio={person.bio} genealogy={genealogy} />;
  const events = buildLifeEvents({ person, genealogy, index, manualEvents, canView: canViewFull });
  const sources = collectSources(genealogy, events);
  if (tab === 'Sources') return <PersonSources groups={sources} />;
  const story = buildLifeStory({ person, events, sources, index });
  return (
    <div className="space-y-5 text-[15px] leading-relaxed">
      {person.bio ? (
        <p className="whitespace-pre-wrap">{person.bio}</p>
      ) : (
        story.paragraphs.map((paragraph, i) => (
          <p key={i}>
            {paragraph.map(({ text, refs }, j) => (
              <span key={j}>
                {text}
                {refs.length > 0 && (
                  <sup>
                    <button type="button" className="px-1 underline" onClick={onSources} aria-label="See sources">
                      {refs.join(', ')}
                    </button>
                  </sup>
                )}{' '}
              </span>
            ))}
          </p>
        ))
      )}
      <Artifacts person={person} tree={tree} />
      <section>
        <h3 className="mb-3 font-serif text-2xl">Life events</h3>
        {error && <p role="alert">Some timeline events could not be loaded.</p>}
        {!error && events.length === 0 && <p className="opacity-70">No life events recorded yet.</p>}
        <ol className="ml-2 border-l border-stone-300 pl-5 dark:border-stone-600">
          {events.map((event) => (
            <li key={event.key} className="relative pb-4 text-sm">
              <span className="absolute top-1.5 -left-[25px] size-2 rounded-full bg-stone-400" />
              <p className="text-xs opacity-70">{[event.date, event.place].filter(Boolean).join(' · ')}</p>
              <strong className="font-medium">{event.label}</strong>
              {event.description && <p>{event.description}</p>}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function Artifacts({ person, tree }: Pick<DrawerProps, 'person' | 'tree'>) {
  const { photos } = usePhotos(tree.id, person.id, tree.userId);
  const { documents } = useDocuments(tree.id, person.id, tree.userId);
  const items = [
    ...photos.map((p) => ({ url: p.thumbnailUrl || p.url, title: p.caption || 'Photo', tab: 'photos' })),
    ...documents.map((d) => ({
      url: d.mimeType?.startsWith('image/') ? d.url : null,
      title: d.name,
      tab: 'documents',
    })),
  ];
  if (!items.length) return null;
  return (
    <section>
      <h3 className="mb-3 font-serif text-2xl">Artifacts</h3>
      <div className="flex gap-2 overflow-x-auto pb-2">
        {items.slice(0, 16).map(({ url, title, tab }, i) => (
          <Link
            key={i}
            href={`/person/${person.id}?tree=${tree.id}&tab=${tab}`}
            className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-lg bg-black/5 text-center text-xs dark:bg-white/10"
          >
            {isRenderableImageUrl(url) ? (
              <Image width={96} height={96} alt={title} src={url} className="size-24 object-contain" />
            ) : (
              title
            )}
          </Link>
        ))}
      </div>
    </section>
  );
}
