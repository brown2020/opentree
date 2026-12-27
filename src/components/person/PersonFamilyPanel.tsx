'use client';

import Image from 'next/image';
import Link from 'next/link';
import type { Person, Relationship } from '@/lib/types';
import { chartParents, childrenWith, pairKey, siblingsOf, type FamilyIndex } from '@/lib/tree/familyIndex';
import { isRenderableImageUrl } from '@/lib/utils/imageUrl';
import { personYearLabel } from '@/lib/utils/personPrivacy';

interface PersonFamilyPanelProps {
  personId: string;
  index: FamilyIndex;
  /** When given, links that research added explain why they were made. */
  relationships?: Relationship[];
  treeId: string;
  getLifespanLabel: (person: Person) => string;
  canViewFull: (person: Person) => boolean;
  onQuickAdd?: (type: 'parent' | 'child' | 'spouse') => void;
  onAddRelationship?: () => void;
}

function Row({ person, treeId, lifespan, badge, why }: { person: Person; treeId: string; lifespan: string; badge?: string; why?: string[] }) {
  return (
    <li>
      <Link
        href={`/person/${person.id}?tree=${treeId}`}
        className="group flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-gray-100 dark:hover:bg-gray-700/60"
      >
        {isRenderableImageUrl(person.profilePhotoUrl) ? (
          <Image src={person.profilePhotoUrl} alt="" width={40} height={40} className="size-10 shrink-0 rounded-full object-cover object-[50%_18%]" />
        ) : (
          <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-[#e7e8dc] font-serif text-sm text-[#576047] italic dark:bg-[#3a4036] dark:text-[#c9d0bb]">
            {person.firstName[0]}
            {person.lastName[0]}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-serif text-[17px] leading-tight text-gray-900 group-hover:underline dark:text-gray-100">
            {[person.firstName, person.middleName, person.lastName].filter(Boolean).join(' ')}
          </span>
          <span className="block text-xs text-gray-600 dark:text-gray-400">{lifespan}</span>
        </span>
        {badge && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
            {badge}
          </span>
        )}
      </Link>
      {why && why.length > 0 && (
        <details className="ml-[3.75rem] text-xs text-gray-600 dark:text-gray-300">
          <summary className="cursor-pointer py-0.5">How we know</summary>
          {why.map((note) => <p key={note} className="pb-1.5 leading-relaxed">{note}</p>)}
        </details>
      )}
    </li>
  );
}

function Heading({ children, onAdd, addLabel }: { children: React.ReactNode; onAdd?: () => void; addLabel?: string }) {
  return (
    <div className="mb-1 mt-4 flex items-center justify-between first:mt-0">
      <h3 className="text-sm text-gray-600 dark:text-gray-400">{children}</h3>
      {onAdd && (
        <button type="button" onClick={onAdd} className="text-xs font-medium text-emerald-800 hover:underline dark:text-emerald-300" aria-label={addLabel}>
          + Add
        </button>
      )}
    </div>
  );
}

function capitalize(v: string) {
  return v.charAt(0).toUpperCase() + v.slice(1);
}

/** Parents, spouses with their children, and siblings, as on an Ancestry person page. */
export function PersonFamilyPanel({
  personId,
  index,
  relationships,
  treeId,
  getLifespanLabel,
  canViewFull,
  onQuickAdd,
  onAddRelationship,
}: PersonFamilyPanelProps) {
  const person = index.byId.get(personId);
  if (!person) return null;
  const get = (id: string) => index.byId.get(id);
  const parentLinks = index.parents.get(personId) ?? [];
  const [father, mother] = chartParents(index, personId);
  const birthParents = parentLinks.filter((p) => p.pedigree === 'birth').map((p) => p.id);
  const orderedParents = [father, mother, ...parentLinks.map((p) => p.id)]
    .filter((id, i, all): id is string => !!id && all.indexOf(id) === i);
  const spouses = index.spouses.get(personId) ?? [];
  const soloChildren = childrenWith(index, personId, null);
  const childrenWithOthers = (index.children.get(personId) ?? []).filter(
    (c) => !soloChildren.includes(c) && !spouses.some((s) => childrenWith(index, personId, s).includes(c))
  );
  const siblings = siblingsOf(index, personId);

  const whyLinked = (type: Relationship['type'], a: string, b: string) =>
    relationships?.find((r) => r.type === type && ((r.person1Id === a && r.person2Id === b) || (type === 'spouse' && r.person1Id === b && r.person2Id === a)))?.notes;
  const parentBadge = (id: string) => {
    const link = parentLinks.find((p) => p.id === id);
    return link && link.pedigree !== 'birth' ? capitalize(link.pedigree) : undefined;
  };
  const childBadge = (childId: string) => {
    const link = (index.parents.get(childId) ?? []).find((p) => p.id === personId);
    return link && link.pedigree !== 'birth' ? capitalize(link.pedigree) : undefined;
  };
  const siblingBadge = (id: string) => {
    const theirs = (index.parents.get(id) ?? []).filter((p) => p.pedigree === 'birth').map((p) => p.id);
    const shared = theirs.filter((p) => birthParents.includes(p)).length;
    if (birthParents.length >= 2 && theirs.length >= 2 && shared === 1) return 'Half';
    if (shared === 0) return 'Step';
    return undefined;
  };

  return (
    <section className="rounded-3xl bg-white p-5 dark:bg-gray-800" aria-labelledby="family-heading">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="family-heading" className="text-2xl tracking-tight text-gray-900 dark:text-gray-100">Family</h2>
        {onAddRelationship && (
          <button type="button" onClick={onAddRelationship} className="text-sm font-medium text-emerald-800 hover:underline dark:text-emerald-300">
            Link person
          </button>
        )}
      </div>

      <Heading onAdd={onQuickAdd && orderedParents.length < 2 ? () => onQuickAdd('parent') : undefined} addLabel="Add parent">
        Parents
      </Heading>
      {orderedParents.length === 0 ? (
        <p className="px-2 text-sm text-gray-600 dark:text-gray-400">No parents recorded</p>
      ) : (
        <ul>
          {orderedParents.map((id) => {
            const p = get(id);
            return p ? <Row key={id} person={p} treeId={treeId} lifespan={getLifespanLabel(p)} badge={parentBadge(id)} why={whyLinked('parent-child', id, personId)} /> : null;
          })}
        </ul>
      )}

      <Heading onAdd={onQuickAdd ? () => onQuickAdd('spouse') : undefined} addLabel="Add spouse">
        Spouses &amp; children
      </Heading>
      {spouses.length === 0 && soloChildren.length === 0 && childrenWithOthers.length === 0 && (
        <p className="px-2 text-sm text-gray-600 dark:text-gray-400">No spouses or children recorded</p>
      )}
      {spouses.map((spouseId) => {
        const spouse = get(spouseId);
        if (!spouse) return null;
        const rel = index.spouseRel.get(pairKey(personId, spouseId));
        const showDate = rel && canViewFull(person) && canViewFull(spouse);
        const marriage = showDate ? personYearLabel(rel.marriageDate, rel.marriageDateText) : '';
        const kids = childrenWith(index, personId, spouseId);
        return (
          <div key={spouseId} className="mb-2">
            <ul>
              <Row person={spouse} treeId={treeId} lifespan={`${getLifespanLabel(spouse)}${marriage ? `, married ${marriage}` : ''}`} why={whyLinked('spouse', personId, spouseId)} />
            </ul>
            {kids.length > 0 && (
              <ul className="ml-5 border-l border-gray-200 pl-2 dark:border-gray-700">
                {kids.map((id) => {
                  const c = get(id);
                  return c ? <Row key={id} person={c} treeId={treeId} lifespan={getLifespanLabel(c)} badge={childBadge(id)} why={whyLinked('parent-child', personId, id)} /> : null;
                })}
              </ul>
            )}
          </div>
        );
      })}
      {(soloChildren.length > 0 || childrenWithOthers.length > 0) && (
        <ul>
          {[...soloChildren, ...childrenWithOthers].map((id) => {
            const c = get(id);
            return c ? <Row key={id} person={c} treeId={treeId} lifespan={getLifespanLabel(c)} badge={childBadge(id)} why={whyLinked('parent-child', personId, id)} /> : null;
          })}
        </ul>
      )}
      {onQuickAdd && (
        <button type="button" onClick={() => onQuickAdd('child')} className="mt-1 px-2 text-xs font-medium text-emerald-800 hover:underline dark:text-emerald-300">
          + Add child
        </button>
      )}

      <Heading>Siblings</Heading>
      {siblings.length === 0 ? (
        <p className="px-2 text-sm text-gray-600 dark:text-gray-400">No siblings recorded</p>
      ) : (
        <ul>
          {siblings.map((id) => {
            const s = get(id);
            return s ? <Row key={id} person={s} treeId={treeId} lifespan={getLifespanLabel(s)} badge={siblingBadge(id)} /> : null;
          })}
        </ul>
      )}
    </section>
  );
}
