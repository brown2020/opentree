'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { GrowButton } from '@/components/research/GrowButton';
import { Modal } from '@/components/ui/Modal';
import { authFetch, readApi } from '@/lib/api/authFetch';
import type { LibraryLead } from '@/lib/research/types';
import { useResearchStore } from '@/lib/research/session';
import {
  descentFrom, directLine, familyRecords, findVoyagers, lineSurnames, sourcedLinks, type DirectLine, type FamousCousin, type Voyager,
} from '@/lib/tree/discoveries';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import type { Person, Relationship } from '@/lib/types';
import { isRenderableImageUrl } from '@/lib/utils/imageUrl';
import { CommonsPortrait } from './CommonsPortrait';
import { useFamousCousins } from './useFamousCousins';

interface DiscoveriesViewProps {
  treeId: string;
  index: FamilyIndex;
  relationships: Relationship[];
  homeId: string;
  canEdit: boolean;
  getLifespanLabel: (person: Person) => string;
}

const nameOf = (p: Person | undefined) => (p ? `${p.firstName} ${p.lastName}`.trim() : 'Unknown');

/** What makes this family remarkable: ships, famous relatives, notable ancestors, and books about them. */
export function DiscoveriesView({ treeId, index, relationships, homeId, canEdit, getLifespanLabel }: DiscoveriesViewProps) {
  const links = useResearchStore((s) => s.views[treeId]?.state?.links);
  // The link map grows in place while research runs.
  const linked = links?.size ?? 0;
  const line = useMemo(() => directLine(index, homeId), [index, homeId]);
  const voyagers = useMemo(() => findVoyagers(index, homeId, line, linked ? links : undefined), [index, homeId, line, links, linked]);
  const stableLinks = useMemo(() => (linked ? new Map(links) : undefined), [links, linked]);
  const famous = useFamousCousins(index, line, stableLinks);
  const records = useMemo(() => familyRecords(index, line), [index, line]);
  const notable = useMemo(
    () => [...line.keys()].map((id) => index.byId.get(id)!).filter((p) => p.id !== homeId && !p.isLiving && p.bio?.includes('From Wikipedia')),
    [index, line, homeId]
  );
  const sourced = useMemo(() => sourcedLinks(relationships), [relationships]);
  const surnames = useMemo(() => lineSurnames(index, line), [index, line]);
  const home = index.byId.get(homeId);
  const generations = Math.max(...[...line.values()].map((l) => l.gen));
  const shared = { treeId, index, line, sourced, getLifespanLabel };

  if (line.size < 3) {
    return (
      <Page>
        <h1 className="font-serif text-4xl">Discoveries</h1>
        <p className="mt-3 max-w-md leading-relaxed opacity-75">
          Early ships, famous relatives, and family histories show up here once {nameOf(home)} has a few generations of ancestors in the tree.
        </p>
        {canEdit && <div className="mt-6 w-fit"><GrowButton treeId={treeId} /></div>}
      </Page>
    );
  }

  return (
    <Page>
      <header>
        <h1 className="font-serif text-4xl tracking-tight sm:text-5xl">Discoveries</h1>
        <p className="mt-2 max-w-xl text-[15px] leading-relaxed opacity-75">
          {(line.size - 1).toLocaleString()} direct ancestors of {nameOf(home)}, {generations} generations back.
        </p>
        {records.length > 0 && (
          <dl className="mt-7 flex flex-wrap gap-x-12 gap-y-5">
            {records.map((r) => (
              <div key={r.title}>
                <dt className="text-sm opacity-70">{r.title}</dt>
                <dd className="font-serif text-2xl">{r.value}</dd>
                <dd><PersonLink id={r.personId} treeId={treeId} index={index} /></dd>
              </div>
            ))}
          </dl>
        )}
      </header>

      {(['Mayflower', 'Fortune'] as const).map((ship) => {
        const aboard = voyagers.filter((v) => v.ship === ship);
        return aboard.length > 0 && <Voyage key={ship} ship={ship} voyagers={aboard} homeName={nameOf(home)} {...shared} />;
      })}

      <FamousRelatives famous={famous} homeId={homeId} {...shared} />

      {notable.length > 0 && (
        <Section title="Ancestors with a place in history" text="Direct ancestors who have their own Wikipedia article.">
          <ul className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
            {notable.slice(0, 12).map((p) => (
              <li key={p.id}>
                <Link href={`/person/${p.id}?tree=${treeId}`} className="group flex gap-4">
                  {isRenderableImageUrl(p.profilePhotoUrl) ? (
                    <Image src={p.profilePhotoUrl} alt="" width={72} height={88} className="h-22 w-18 shrink-0 rounded-xl object-cover object-top" />
                  ) : (
                    <span className="grid h-22 w-18 shrink-0 place-items-center rounded-xl bg-black/5 font-serif text-2xl italic dark:bg-white/10" aria-hidden>{p.firstName[0]}{p.lastName[0]}</span>
                  )}
                  <span className="min-w-0">
                    <span className="block font-serif text-xl leading-tight group-hover:underline">{nameOf(p)}</span>
                    <span className="block text-xs opacity-70">{getLifespanLabel(p)}</span>
                    <span className="mt-1 line-clamp-3 text-sm leading-snug opacity-80">{p.bio}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <FamilyBooks surnames={surnames} />
    </Page>
  );
}

const Page = ({ children }: { children: ReactNode }) => (
  <div className="absolute inset-0 isolate overflow-y-auto overscroll-contain bg-gray-50 text-gray-900 dark:bg-gray-900 dark:text-gray-100">
    <div aria-hidden className="pointer-events-none sticky top-0 z-10 -mb-28 h-28 bg-linear-to-b from-gray-50 from-55% to-transparent dark:from-gray-900" />
    <div className="mx-auto max-w-5xl px-5 pt-28 pb-40 sm:px-10">{children}</div>
  </div>
);

const Section = ({ title, text, children }: { title: string; text?: string; children: ReactNode }) => (
  <section className="mt-16">
    <h2 className="font-serif text-3xl tracking-tight">{title}</h2>
    {text && <p className="mt-1 mb-6 max-w-2xl text-sm leading-relaxed opacity-75">{text}</p>}
    {children}
  </section>
);

const PersonLink = ({ id, treeId, index }: { id: string; treeId: string; index: FamilyIndex }) => (
  <Link href={`/person/${id}?tree=${treeId}`} className="text-sm font-medium text-emerald-800 hover:underline dark:text-emerald-300">{nameOf(index.byId.get(id))}</Link>
);

interface Shared {
  treeId: string;
  index: FamilyIndex;
  line: DirectLine;
  sourced: Set<string>;
  getLifespanLabel: (person: Person) => string;
}

const SHIPS = {
  Mayflower: { year: 1620, about: 'carried the first Plymouth settlers across the Atlantic in 1620. About half of them did not live through the first winter.' },
  Fortune: { year: 1621, about: 'was the second English ship to reach Plymouth, in November 1621, with about 35 settlers and no supplies.' },
};

function Voyage({ ship, voyagers, homeName, ...shared }: Shared & { ship: 'Mayflower' | 'Fortune'; voyagers: Voyager[]; homeName: string }) {
  const direct = voyagers.filter((v) => v.direct);
  const others = voyagers.filter((v) => !v.direct);
  const [open, setOpen] = useState<string | null>(direct[0]?.personId ?? null);
  const { index, treeId } = shared;
  return (
    <section className="relative mt-14 overflow-hidden rounded-[28px] bg-[#dbe6e6] p-6 sm:p-9 dark:bg-[#1f2d33]">
      <ShipDrawing className="pointer-events-none absolute -right-6 top-2 h-28 text-[#24505f] opacity-20 sm:-top-6 sm:right-6 sm:h-60 sm:opacity-15 dark:text-[#a9d0dc]" />
      <p className="font-serif text-lg italic opacity-80">{SHIPS[ship].year}</p>
      <h2 className="max-w-lg font-serif text-3xl leading-tight tracking-tight sm:text-4xl">
        {direct.length > 0
          ? `${direct.length} ${direct.length === 1 ? 'ancestor' : 'ancestors'} aboard the ${ship}`
          : `${others.length} ${others.length === 1 ? 'relative' : 'relatives'} aboard the ${ship}`}
      </h2>
      <p className="mt-2 max-w-lg text-sm leading-relaxed opacity-80">The {ship} {SHIPS[ship].about}</p>

      {direct.length > 0 && (
        <ul className="mt-6 divide-y divide-black/10 dark:divide-white/10">
          {direct.map((v) => (
            <li key={v.personId}>
              <button type="button" aria-expanded={open === v.personId} onClick={() => setOpen(open === v.personId ? null : v.personId)} className="flex w-full flex-wrap items-baseline gap-x-3 py-3 text-left">
                <span className="font-serif text-xl">{nameOf(index.byId.get(v.personId))}</span>
                <span className="text-sm opacity-75">{v.relation}</span>
                <span className="ml-auto text-sm opacity-70" aria-hidden>{open === v.personId ? 'Hide line' : 'Show line'}</span>
              </button>
              {open === v.personId && <Descent {...shared} ancestorId={v.personId} byName={v.basis === 'name'} />}
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <p className="mt-5 text-sm leading-relaxed">
          <span className="opacity-75">{direct.length > 0 ? 'Also aboard, in this tree: ' : `In this tree, not direct ancestors of ${homeName}: `}</span>
          {others.map((v, i) => (
            <span key={v.personId}>{i > 0 && ', '}<PersonLink id={v.personId} treeId={treeId} index={index} />{v.relation && <span className="opacity-75"> ({lower(v.relation)})</span>}</span>
          ))}
        </p>
      )}
      <p className="mt-6 max-w-2xl text-xs leading-relaxed opacity-70">
        This follows the parents recorded in your tree. It is not a lineage-society approval: those societies ask for proof of every birth, marriage, and death along the line.
      </p>
    </section>
  );
}

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** The line from an ancestor down to the home person, with how well each step is backed. */
function Descent({ ancestorId, byName, treeId, index, line, sourced, getLifespanLabel }: Shared & { ancestorId: string; byName: boolean }) {
  const path = descentFrom(line, ancestorId);
  const unsourced = path.slice(1).filter((id, i) => !sourced.has(`${path[i]}>${id}`)).length;
  return (
    <div className="pb-5">
      <ol className="flex flex-wrap items-stretch gap-y-3">
        {path.map((id, i) => {
          const backed = i === 0 || sourced.has(`${path[i - 1]}>${id}`);
          return (
            <li key={id} className="flex items-center">
              {i > 0 && (
                <span title={backed ? 'A source backs this link' : 'No source for this link yet'} aria-label={backed ? 'child, with a source' : 'child, no source yet'} role="img"
                  className={`mx-1 w-5 border-t-2 ${backed ? 'border-emerald-700 dark:border-emerald-400' : 'border-dashed border-amber-700 dark:border-amber-400'}`} />
              )}
              <span className="rounded-xl bg-white/70 px-3 py-2 leading-tight dark:bg-black/25">
                <PersonLink id={id} treeId={treeId} index={index} />
                <span className="block text-xs opacity-70">{getLifespanLabel(index.byId.get(id)!)}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-xs opacity-80">
        {unsourced === 0 ? 'Every link on this line has a source.' : `${unsourced} of ${path.length - 1} links ${unsourced === 1 ? 'has' : 'have'} no source yet (dashed).`}
        {byName && ' Recognized by name and dates, so check that this is the same person.'}
      </p>
    </div>
  );
}

function FamousRelatives({ famous, homeId, ...shared }: Shared & { famous: ReturnType<typeof useFamousCousins>; homeId: string }) {
  const { cousins, total, answered, failed, searching } = famous;
  const [chosen, setChosen] = useState<FamousCousin | null>(null);
  const [all, setAll] = useState(false);
  if (total === 0) return null;
  const { index } = shared;
  return (
    <Section title="Famous relatives" text={`Well-known people who share an ancestor with ${nameOf(index.byId.get(homeId))}, worked out from family links on Wikidata.`}>
      {searching && (
        <p role="status" className="mb-5 text-sm opacity-75">
          <span className="mr-2 inline-block size-2 rounded-full bg-emerald-600 motion-safe:animate-pulse" />
          Following the descendants of {total} ancestors, {answered + failed} done
        </p>
      )}
      {cousins.length > 0 ? (
        <>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 lg:grid-cols-4">
            {cousins.slice(0, all ? 80 : 12).map((c) => (
              <li key={c.person.id}>
                <button type="button" onClick={() => setChosen(c)} className="group block w-full text-left">
                  <CommonsPortrait file={c.person.image} name={c.person.name} className="aspect-[4/5] w-full rounded-2xl" />
                  <span className="mt-2.5 block font-serif text-xl leading-tight group-hover:underline">{c.person.name}</span>
                  <span className="mt-0.5 block text-sm text-emerald-800 dark:text-emerald-300">{c.label}</span>
                  <span className="block text-xs opacity-70">through {nameOf(index.byId.get(c.sharedId))}</span>
                </button>
              </li>
            ))}
          </ul>
          {cousins.length > 12 && !all && (
            <button type="button" onClick={() => setAll(true)} className="mt-7 rounded-full border border-gray-300 px-5 py-2.5 text-sm font-medium hover:bg-gray-100 dark:border-gray-600 dark:hover:bg-gray-800">
              Show {Math.min(80, cousins.length)} famous relatives
            </button>
          )}
        </>
      ) : !searching && (
        <p className="text-sm opacity-75">{failed > 0 ? 'Wikidata did not answer. Open this view again in a few minutes.' : 'No famous relatives found through these ancestors yet.'}</p>
      )}
      <Modal isOpen={!!chosen} onClose={() => setChosen(null)} title={chosen ? `${chosen.person.name}, ${lower(chosen.label)}` : ''} size="lg">
        {chosen && <CousinChart cousin={chosen} {...shared} />}
      </Modal>
    </Section>
  );
}

/** Two lines down from the shared ancestor: one through this tree, one through Wikidata. */
function CousinChart({ cousin, treeId, index, line }: Shared & { cousin: FamousCousin }) {
  const { person, sharedId, path } = cousin;
  const ours = descentFrom(line, sharedId).slice(1);
  const theirs = path.slice(1);
  const box = 'rounded-xl px-3 py-2 text-center text-sm leading-snug';
  return (
    <div>
      {person.description && <p className="mb-5 text-center text-sm text-gray-600 dark:text-gray-300">{person.description}</p>}
      <div className={`${box} mx-auto w-fit bg-emerald-800 text-white`}>
        <p className="text-xs opacity-80">Shared ancestor</p>
        <p className="font-serif text-lg">{nameOf(index.byId.get(sharedId))}</p>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-4">
        <ol className="space-y-1.5" aria-label="Line in this tree">
          {ours.map((id) => (
            <li key={id} className={`${box} bg-gray-100 dark:bg-gray-700`}><PersonLink id={id} treeId={treeId} index={index} /></li>
          ))}
        </ol>
        <ol className="space-y-1.5" aria-label={`Line to ${person.name}`}>
          {theirs.map((step, i) => (
            <li key={step.id} className={`${box} ${i === theirs.length - 1 ? 'bg-amber-100 font-semibold dark:bg-amber-900/60' : 'bg-gray-100 dark:bg-gray-700'}`}>
              {step.name === 'Private' ? 'Private' : <a href={`https://www.wikidata.org/wiki/${step.id}`} target="_blank" rel="noreferrer" className="hover:underline">{step.name}</a>}
            </li>
          ))}
        </ol>
      </div>
      <p className="mt-5 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
        The left line is your tree. The right line is recorded on Wikidata, which volunteers edit, so check it before you rely on it. If only one parent is shared at the top, this is a half relationship.
      </p>
    </div>
  );
}

const books = new Map<string, LibraryLead[]>();

function FamilyBooks({ surnames }: { surnames: string[] }) {
  const [, setLoaded] = useState(0);
  const key = surnames.join('|');
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const surname of key.split('|').filter((s) => s && !books.has(s))) {
        if (!live) return;
        const result = await readApi<{ leads: LibraryLead[] }>(await authFetch('/api/research/lookup', { method: 'POST', body: JSON.stringify({ op: 'library', surname }) })).catch(() => null);
        if (result?.ok) books.set(surname, result.data.leads);
        if (live) setLoaded((n) => n + 1);
      }
    })();
    return () => { live = false; };
  }, [key]);
  const found = surnames.flatMap((s) => (books.get(s)?.length ? [{ surname: s, leads: books.get(s)! }] : []));
  if (found.length === 0) return null;
  return (
    <Section title="Books about your families" text="Digitized family histories, free to read at the Internet Archive. A shared surname does not make it your branch, so look for names and places you know.">
      <div className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
        {found.map(({ surname, leads }) => (
          <div key={surname}>
            <h3 className="font-serif text-xl">{surname}</h3>
            <ul className="mt-2 space-y-2.5 text-sm">
              {leads.slice(0, 4).map((lead) => (
                <li key={lead.url} className="leading-snug">
                  <a href={lead.url} target="_blank" rel="noreferrer" className="hover:underline">{lead.title}</a>
                  <span className="block text-xs opacity-70">{[lead.creator, lead.year].filter(Boolean).join(', ')}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Section>
  );
}

const ShipDrawing = ({ className }: { className: string }) => (
  <svg viewBox="0 0 200 200" className={className} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
    <path d="M22 132h22l6 10h84l14-24h32l-14 34q-6 14-22 14H52q-16 0-22-14z" />
    <path d="M62 142V40M104 142V22M148 118V52M178 118l18-22" />
    <path d="M40 60q22 8 44 0l4 30q-26 9-52 0zM80 38q24 9 48 0l5 34q-29 10-58 0zM74 82q30 10 60 0l4 40q-34 10-68 0zM36 98q26 8 52 0l2 26q-28 8-56 0zM136 64q14 5 26 0l6 38q-18 6-34 0z" />
    <path d="M62 40l14 5-14 5M104 22l16 5-16 6M148 52l12 4-12 5M4 178q12-8 24 0t24 0 24 0 24 0 24 0 24 0 24 0 24 0" />
  </svg>
);
