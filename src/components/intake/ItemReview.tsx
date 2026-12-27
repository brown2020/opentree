'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { displayGedcomDateString } from '@/lib/gedcom/date';
import { FACT_LABELS } from '@/lib/gedcom/factTypes';
import type { ReadFact, ReadPerson } from '@/lib/intake/material';
import { planIntake, seemsLiving, suggestChoices, type PersonChoice } from '@/lib/intake/plan';
import { kindLabel, type IntakeItem, type SaveChoices } from '@/lib/intake/session';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import type { Person } from '@/lib/types';
import { PersonPicker } from './PersonPicker';

interface ItemReviewProps {
  item: IntakeItem;
  index: FamilyIndex;
  persons: Person[];
  homeId: string | null;
  isPublic: boolean;
  /** People the last picture was kept with, for going through a stack of them. */
  lastKept: string[];
  getLifespanLabel: (person: Person) => string;
  onSave: (choices: SaveChoices) => void;
  onSkip: () => void;
}

const FIELD = 'min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-base text-gray-900 focus:border-emerald-600 focus:outline-none dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100';
const factText = (f: ReadFact) => [f.tag === 'EVEN' ? '' : FACT_LABELS[f.tag] ?? '', f.value, f.date && displayGedcomDateString(f.date), f.place].filter(Boolean).join(', ');
const treeName = (p: Person | undefined) => (p ? `${p.firstName} ${p.lastName}`.replace(/ Unknown$/, '') : '');

/** One thing the family brought, what was read in it, and what would go into the tree. */
export function ItemReview({ item, index, persons, homeId, isPublic, lastKept, getLifespanLabel, onSave, onSkip }: ItemReviewProps) {
  const reading = item.reading!;
  const [title, setTitle] = useState(reading.title);
  const [choices, setChoices] = useState<PersonChoice[]>(() => suggestChoices(reading, index, homeId));
  const [keepWith, setKeepWith] = useState<string[]>(() => {
    const included = suggestChoices(reading, index, homeId).filter((c) => c.include);
    if (reading.kind === 'photo') return included.length ? included.map((c) => c.ref) : lastKept.filter((id) => index.byId.has(id));
    const teller = reading.people.find((p) => p.teller)?.ref;
    const first = included.find((c) => c.ref === teller) ?? included[0];
    return first ? [first.ref] : [];
  });
  const isPhoto = reading.kind === 'photo';
  const set = (ref: string, change: Partial<PersonChoice>) => setChoices((list) => list.map((c) => (c.ref === ref ? { ...c, ...change } : c)));
  const choiceOf = (ref: string) => choices.find((c) => c.ref === ref);
  const nameOf = (key: string) => {
    const c = choiceOf(key);
    if (!c) return treeName(index.byId.get(key));
    return c.matchId ? treeName(index.byId.get(c.matchId)) : `${c.given} ${c.surname}`.trim() || 'Someone';
  };
  const plan = useMemo(() => planIntake(reading, choices, index, { runId: 'preview', userId: '', seq: 0 }), [reading, choices, index]);
  const included = new Set(choices.filter((c) => c.include && (c.matchId || c.given.trim())).map((c) => c.ref));
  const kept = keepWith.filter((k) => (choiceOf(k) ? included.has(k) : index.byId.has(k)));
  const keepable = [...choices.filter((c) => included.has(c.ref)).map((c) => c.ref), ...keepWith.filter((k) => !choiceOf(k))];
  const showsLiving = choices.some((c) => included.has(c.ref) && (c.matchId ? index.byId.get(c.matchId)?.isLiving : c.living)) && kept.some((k) => { const c = choiceOf(k); return !(c && !c.matchId ? c.living : index.byId.get(c?.matchId ?? k)?.isLiving); });
  const nothing = included.size === 0 && kept.length === 0;

  return (
    <section aria-label={`Look at ${title}`} className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-gray-200 dark:bg-gray-800 dark:ring-gray-700">
      {item.preview && (
        // eslint-disable-next-line @next/next/no-img-element -- a local preview of the file itself
        <img src={item.preview} alt={reading.about || title} className="max-h-[min(44vh,28rem)] w-full bg-gray-100 object-contain dark:bg-gray-900" />
      )}
      <div className="p-5 sm:p-8">
        <label className="block">
          <span className="text-sm text-gray-600 dark:text-gray-300">{kindLabel(reading)}{reading.date ? `, ${displayGedcomDateString(reading.date) || reading.date}` : ''}</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className="mt-1 w-full border-b border-transparent bg-transparent font-serif text-3xl text-gray-900 hover:border-gray-300 focus:border-emerald-600 focus:outline-none dark:text-gray-100" aria-label="Title" />
        </label>
        {reading.about && <p className="mt-2 text-base leading-relaxed text-gray-700 dark:text-gray-200">{reading.about}</p>}
        {reading.text && (
          <details className="mt-4" open={Boolean(item.file) && reading.text.length < 700}>
            <summary className="flex min-h-11 w-fit cursor-pointer items-center text-[15px] font-medium text-emerald-700 hover:underline dark:text-emerald-400">What it says</summary>
            <p className="max-h-96 overflow-y-auto whitespace-pre-wrap rounded-2xl bg-gray-50 p-4 font-serif text-lg leading-relaxed text-gray-900 dark:bg-gray-900 dark:text-gray-100" lang={reading.translation ? '' : undefined}>{reading.text}</p>
            {reading.translation && (
              <>
                <p className="mb-2 mt-4 text-sm text-gray-600 dark:text-gray-300">In English, translated by AI from {reading.language || 'another language'}</p>
                <p className="max-h-96 overflow-y-auto whitespace-pre-wrap rounded-2xl bg-gray-50 p-4 font-serif text-lg leading-relaxed text-gray-900 dark:bg-gray-900 dark:text-gray-100">{reading.translation}</p>
              </>
            )}
          </details>
        )}

        {reading.people.length > 0 && (
          <div className="mt-7">
            <h3 className="font-serif text-2xl text-gray-900 dark:text-gray-100">Who it tells about</h3>
            <ul className="mt-3 space-y-3">
              {reading.people.map((p) => (
                <PersonRow key={p.ref} person={p} choice={choiceOf(p.ref)!} index={index} persons={persons} getLifespanLabel={getLifespanLabel}
                  onChange={(change) => set(p.ref, change)} livingByDefault={seemsLiving(p, reading)} />
              ))}
            </ul>
          </div>
        )}
        {plan.joined.length > 0 && (
          <ul className="mt-5 space-y-1.5 text-base text-gray-800 dark:text-gray-200">
            {plan.joined.map((l) => {
              const sex = reading.people.find((p) => p.ref === l.a)?.gender;
              const words = l.relation === 'spouse' ? 'married' : l.relation === 'sibling' ? 'is a brother or sister of' : `is the ${sex === 'male' ? 'father' : sex === 'female' ? 'mother' : 'parent'} of`;
              return <li key={`${l.relation}${l.a}${l.b}`}>{nameOf(l.a)} {words} {nameOf(l.b)}</li>;
            })}
          </ul>
        )}
        <Notes title="Your tree says something different, and stays as it is" lines={plan.conflicts} />
        <Notes title="Not joined" lines={plan.skipped} />
        <Notes title="Worth asking a relative" lines={reading.unclear} />

        <div className="mt-7">
          <h3 className="font-serif text-2xl text-gray-900 dark:text-gray-100">{isPhoto ? 'Who is in this picture?' : item.file ? 'Whose papers does it go with?' : 'Whose notes do these words go with?'}</h3>
          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            {keepable.map((key) => (
              <label key={key} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-gray-300 px-4 text-[15px] text-gray-900 has-checked:border-emerald-700 has-checked:bg-emerald-50 has-focus-visible:outline-2 has-focus-visible:outline-emerald-600 dark:border-gray-600 dark:text-gray-100 dark:has-checked:bg-emerald-950/60">
                <input type="checkbox" checked={keepWith.includes(key)} onChange={(e) => setKeepWith((list) => (e.target.checked ? [...list, key] : list.filter((k) => k !== key)))} className="size-4 accent-emerald-700" />
                {nameOf(key)}
              </label>
            ))}
            <PersonPicker label={keepable.length ? 'Someone else' : 'Choose someone'} persons={persons} getLifespanLabel={getLifespanLabel} onChoose={(id) => setKeepWith((list) => (list.includes(id) ? list : [...list, id]))} />
          </div>
          {item.file && kept.length === 0 && <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">Without a choice here, the {isPhoto ? 'picture' : 'file'} itself is not kept.</p>}
          {isPublic && showsLiving && <p className="mt-3 rounded-2xl bg-amber-50 px-4 py-3 text-[15px] text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">This tree is public and this mentions living people. Anyone could see it on the page of someone who has died. Keep it with a living person to keep it private.</p>}
        </div>

        {item.error && <p role="alert" className="mt-5 rounded-2xl bg-red-50 px-4 py-3 text-[15px] text-red-800 dark:bg-red-950 dark:text-red-200">{item.error}</p>}
        <div className="mt-7 flex flex-wrap items-center gap-3">
          <Button size="lg" className="min-h-12 rounded-full! px-8" loading={item.state === 'saving'} disabled={nothing} onClick={() => onSave({ title, people: choices, keepWith: kept })}>Save to the tree</Button>
          <Button size="lg" variant="ghost" className="min-h-12 rounded-full!" disabled={item.state === 'saving'} onClick={onSkip}>Skip</Button>
        </div>
      </div>
    </section>
  );
}

function PersonRow({ person, choice, index, persons, getLifespanLabel, onChange, livingByDefault }: {
  person: ReadPerson; choice: PersonChoice; index: FamilyIndex; persons: Person[]; getLifespanLabel: (p: Person) => string; onChange: (change: Partial<PersonChoice>) => void; livingByDefault: boolean;
}) {
  const match = choice.matchId ? index.byId.get(choice.matchId) : undefined;
  const label = match ? treeName(match) : `${choice.given} ${choice.surname}`.trim() || (person.teller ? 'The person telling this' : 'Someone');
  return (
    <li className={`rounded-2xl border p-4 ${choice.include ? 'border-gray-200 dark:border-gray-600' : 'border-dashed border-gray-300 opacity-70 dark:border-gray-600'}`}>
      <div className="flex items-start gap-3">
        <input type="checkbox" checked={choice.include} onChange={(e) => onChange({ include: e.target.checked })} aria-label={`Include ${label}`} className="mt-1 size-5 shrink-0 accent-emerald-700" />
        <div className="min-w-0 flex-1">
          <p className="text-lg font-medium text-gray-900 dark:text-gray-100">{label}</p>
          <p className="text-sm text-gray-600 dark:text-gray-300">{match ? `Already in your tree${getLifespanLabel(match) ? `, ${getLifespanLabel(match)}` : ''}` : person.teller && !choice.given ? 'Choose who is speaking' : 'New'}{person.marriedName && !match ? `, married name ${person.marriedName}` : ''}</p>
          {person.facts.length > 0 && <ul className="mt-1.5 space-y-0.5 text-[15px] text-gray-800 dark:text-gray-200">{person.facts.map((f, i) => <li key={i} title={`“${f.quote}”`}>{factText(f)}</li>)}</ul>}
          {choice.include && (
            <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1">
              {match && <button type="button" onClick={() => onChange({ matchId: null, living: livingByDefault })} className="min-h-11 text-[15px] font-medium text-emerald-700 hover:underline dark:text-emerald-400">Not the same person</button>}
              <PersonPicker label={match ? 'Someone else in the tree' : 'Already in my tree'} persons={persons} getLifespanLabel={getLifespanLabel} onChoose={(id) => onChange({ matchId: id, living: index.byId.get(id)?.isLiving ?? true })} />
            </div>
          )}
          {choice.include && !match && (
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <input value={choice.given} onChange={(e) => onChange({ given: e.target.value })} maxLength={100} placeholder="First name" aria-label="First name" className={FIELD} />
              <input value={choice.surname} onChange={(e) => onChange({ surname: e.target.value })} maxLength={100} placeholder="Last name" aria-label="Last name" className={FIELD} />
              <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[15px] text-gray-800 dark:text-gray-200">
                <input type="checkbox" checked={choice.living} onChange={(e) => onChange({ living: e.target.checked })} className="size-5 accent-emerald-700" />
                Living, so keep private
              </label>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

function Notes({ title, lines }: { title: string; lines: string[] }) {
  if (lines.length === 0) return null;
  return (
    <div className="mt-5 rounded-2xl bg-amber-50 px-4 py-3 text-[15px] text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
      <p className="font-medium">{title}</p>
      <ul className="mt-1 space-y-1">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
    </div>
  );
}
