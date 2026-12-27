'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { ViewMode } from '@/app/(dashboard)/tree/[treeId]/page';
import type { Person, Relationship, Tree } from '@/lib/types';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import { ahnentafelTitle, type FanWedge } from '@/lib/tree/fanChart';
import { GrowButton } from '@/components/research/GrowButton';
import { useResearchStore } from '@/lib/research/session';
import { Modal } from '@/components/ui/Modal';
import { ActivityFeed } from '../ActivityFeed';
import { TreeSearch } from '../TreeSearch';
import { FanChart, type FanCamera } from './FanChart';
import { FanPersonDrawer } from './FanPersonDrawer';
import styles from './fan.module.css';

const FamilyMapView = dynamic(() => import('../map/FamilyMapView').then((m) => m.FamilyMapView), { ssr: false });
const DiscoveriesView = dynamic(() => import('../discoveries/DiscoveriesView').then((m) => m.DiscoveriesView), { ssr: false });

interface FanWorkspaceProps {
  view: 'fan' | 'map' | 'discoveries';
  relationships: Relationship[];
  tree: Tree;
  index: FamilyIndex;
  rootId: string;
  generations: number;
  onGenerations: (count: number) => void;
  camera: RefObject<FanCamera | null>;
  canEdit: boolean;
  canViewFull: (person: Person) => boolean;
  getLifespanLabel: (person: Person) => string;
  onView: (view: ViewMode) => void;
  onCenter: (id: string) => void;
  onSetHome: (id: string) => void;
  onCalculate: () => void;
  onSettings: () => void;
  onAdd: () => void;
  onDelete: (person: Person) => void;
  onLink: (person: Person) => void;
}

const views = [
  ['fan', 'Tree'],
  ['map', 'Map'],
  ['discoveries', 'Discoveries'],
  ['connected', 'Connected'],
  ['people', 'People'],
  ['checker', 'Research'],
] as const;

export function FanWorkspace({
  view: current,
  relationships,
  tree,
  index,
  rootId,
  generations,
  onGenerations,
  camera,
  canEdit,
  canViewFull,
  getLifespanLabel,
  onView,
  onCenter,
  onSetHome,
  onCalculate,
  onSettings,
  onAdd,
  onDelete,
  onLink,
}: FanWorkspaceProps) {
  const [selection, select] = useState<FanWedge | null>(null);
  const [activity, setActivity] = useState(false);
  const researching = useResearchStore((s) => s.panelOpen);
  const search = useRef<HTMLDivElement>(null);
  const people = useMemo(() => [...index.byId.values()], [index]);
  const person = selection?.id ? index.byId.get(selection.id) : null;
  const child = selection?.childId && !selection.id ? index.byId.get(selection.childId) : null;
  const missing = selection && selection.ahnentafel % 2 ? 'mother' : 'father';

  const openSearch = () => {
    search.current?.showPopover();
    search.current?.querySelector('input')?.focus();
  };
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== 'k' ||
        document.querySelector('dialog[open]')
      )
        return;
      event.preventDefault();
      openSearch();
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, []);

  return (
    <section className={styles.workspace} aria-label="Family tree" data-fan-workspace data-panel={researching}>
      {current === 'map' ? (
        <FamilyMapView treeId={tree.id} index={index} homeId={rootId} getLifespanLabel={getLifespanLabel} />
      ) : current === 'discoveries' ? (
        <DiscoveriesView treeId={tree.id} index={index} relationships={relationships} homeId={rootId} canEdit={canEdit} getLifespanLabel={getLifespanLabel} />
      ) : <FanChart
        rootId={rootId}
        index={index}
        generations={generations}
        onGenerations={onGenerations}
        camera={camera}
        onSelect={select}
        getLifespanLabel={getLifespanLabel}
        layoutPicker={
          <label className={styles.pill}>
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden
            >
              <path d="M12 20 2 10Q12-2 22 10ZM7 15q5-6 10 0M12 20V4" />
            </svg>
            <select aria-label="Chart layout" value="fan" onChange={(e) => onView(e.target.value as ViewMode)}>
              <option value="fan">Fan chart</option>
              <option value="pedigree">Pedigree</option>
              <option value="descendants">Descendants</option>
              <option value="family">Family</option>
              <option value="connected">Connected</option>
            </select>
          </label>
        }
      />}
      <div className={styles.top}>
        <button
          type="button"
          popoverTarget="fan-menu"
          className={`${styles.pill} min-w-0 gap-2 px-5`}
          aria-label={`Tree menu: ${tree.name}`}
        >
          <span className="truncate font-serif text-xl italic tracking-tight">{tree.name}</span>
          <span aria-hidden>⌄</span>
        </button>
        <div className="ml-auto flex shrink-0 gap-2">
          {canEdit && <GrowButton treeId={tree.id} className={styles.grow} />}
          <button
            type="button"
            onClick={openSearch}
            className={`${styles.pill} gap-2 px-4`}
            aria-label="Search people"
            aria-keyshortcuts="Control+k Meta+k"
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden
            >
              <circle cx="10" cy="10" r="6.5" />
              <path d="m15 15 6 6" />
            </svg>
            <span className={styles.wide}>Search</span> <kbd className="hidden text-xs opacity-60 xl:inline">⌘ K</kbd>
          </button>
          {canEdit && (
            <button type="button" onClick={onAdd} className={styles.pill} aria-label="Add Person" title="Add Person">
              <span className="text-2xl font-light">+</span>
            </button>
          )}
        </div>
      </div>
      <div id="fan-menu" popover="auto" className={styles.menu} onClick={(event) => event.currentTarget.hidePopover()}>
        <Link href="/dashboard">Dashboard</Link>
        <Link href={`/tree/${tree.id}/family`}>Family book &amp; stories</Link>
        {canEdit && <Link href={`/tree/${tree.id}/add`}>Add photos, letters &amp; memories</Link>}
        {tree.rootPersonId && tree.rootPersonId !== rootId && index.byId.has(tree.rootPersonId) && (
          <button type="button" onClick={() => onCenter(tree.rootPersonId!)}>
            Return to home person
          </button>
        )}
        <button type="button" onClick={() => onView('indexes')}>
          Surnames &amp; places
        </button>
        <button type="button" onClick={() => onView('places')}>
          Places &amp; time
        </button>
        <button type="button" onClick={onCalculate}>
          Relationship calculator
        </button>
        <button type="button" onClick={() => setActivity(true)}>
          Recent activity
        </button>
        <button type="button" onClick={onSettings}>
          Tree settings
        </button>
      </div>
      <div ref={search} popover="auto" className={styles.search}>
        <TreeSearch
          persons={people}
          getLifespanLabel={getLifespanLabel}
          onSelectPerson={(id) => {
            search.current?.hidePopover();
            onCenter(id);
          }}
        />
      </div>
      <nav role="tablist" aria-label="Tree views" className={`${styles.pill} ${styles.views}`}>
        {views.map(([view, label]) => (
          <button type="button" key={view} role="tab" aria-selected={view === current} onClick={() => onView(view)}>
            {label}
          </button>
        ))}
      </nav>
      {selection && person && (
        <FanPersonDrawer
          key={person.id}
          person={person}
          tree={tree}
          index={index}
          relationship={
            selection.generation === 0 ? 'Chart center' : ahnentafelTitle(selection.ahnentafel, person.gender)
          }
          getLifespanLabel={getLifespanLabel}
          canViewFull={canViewFull}
          canEdit={canEdit}
          onClose={() => select(null)}
          onCenter={() => {
            select(null);
            onCenter(person.id);
          }}
          onSetHome={() => {
            select(null);
            onSetHome(person.id);
          }}
          onLink={() => {
            select(null);
            onLink(person);
          }}
          onDelete={() => {
            select(null);
            onDelete(person);
          }}
        />
      )}
      <Modal isOpen={!!child} title="Missing ancestor" onClose={() => select(null)}>
        {child && (
          <div className="space-y-4 text-sm">
            <p>
              {child.firstName} {child.lastName}’s {missing} is not in the tree yet.
            </p>
            <div className="flex flex-wrap gap-4 text-emerald-700 dark:text-emerald-400">
              <Link href={`/person/${child.id}?tree=${tree.id}`}>View {child.firstName}’s profile</Link>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    select(null);
                    onLink(child);
                  }}
                >
                  Link a parent
                </button>
              )}
              <button type="button" onClick={() => onView('checker')}>
                Research hub
              </button>
            </div>
          </div>
        )}
      </Modal>
      <Modal isOpen={activity} title="Recent activity" onClose={() => setActivity(false)}>
        <ActivityFeed treeId={tree.id} />
      </Modal>
    </section>
  );
}
