'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { SproutIcon } from '@/components/research/GrowButton';
import { CommonsPortrait } from '@/components/tree/discoveries/CommonsPortrait';
import { useAuth } from '@/lib/hooks/useAuth';
import { createTree } from '@/lib/firebase/firestore';
import { createFamily } from '@/lib/tree/createFamily';
import { emptySketch, FAMOUS_FAMILIES, famousPlan, planSketch, type SketchEntry, type SketchErrors, type SketchPlan, type Slot } from '@/lib/tree/familySketch';
import { SketchChart } from './SketchChart';

/** Where every family begins: sketch the people you know, or open a well-documented family, and research takes it from there. */
export function StartFamily({ onEmptyTree }: { onEmptyTree: () => void }) {
  const router = useRouter();
  const { user } = useAuth();
  const [sketch, setSketch] = useState(emptySketch);
  const [errors, setErrors] = useState<SketchErrors>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const change = (slot: Slot, entry: SketchEntry) => {
    setSketch((s) => ({ ...s, [slot]: entry }));
    setErrors((e) => ({ ...e, [slot]: undefined }));
  };

  const make = async (what: string, work: (userId: string) => Promise<string>) => {
    if (!user || busy) return;
    setBusy(what);
    setFailure(null);
    try {
      router.push(await work(user.uid));
    } catch {
      setFailure('The tree could not be saved. Check your connection and try again.');
      setBusy(null);
    }
  };
  const open = (what: string, plan: SketchPlan) =>
    make(what, async (userId) => `/tree/${await createFamily(userId, plan)}${plan.canResearch ? '?grow=1' : ''}`);

  const result = planSketch(sketch);
  const canResearch = 'plan' in result && result.plan.canResearch;
  const named = sketch.self.name.trim().length > 0;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if ('errors' in result) {
      setErrors(result.errors);
      const first = Object.keys(result.errors)[0];
      document.getElementById(`sketch-${first}`)?.focus();
      return;
    }
    void open('sketch', result.plan);
  };

  return (
    <div className="mx-auto max-w-6xl pb-16">
      <h1 className="max-w-2xl font-serif text-4xl leading-[1.08] tracking-tight text-gray-900 sm:text-5xl dark:text-gray-100">
        Who are your people?
      </h1>
      <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-gray-600 dark:text-gray-300">
        Write down the family you know. OpenTree searches open records for everyone who has died and keeps following their parents back.
      </p>

      <form onSubmit={submit} noValidate className="mt-8">
        <SketchChart sketch={sketch} errors={errors} onChange={change} />
        {failure && <p role="alert" className="mt-5 text-sm text-red-700 dark:text-red-300">{failure}</p>}
        <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
          <button
            type="submit"
            disabled={!!busy}
            className="inline-flex items-center gap-2 rounded-full bg-emerald-700 px-7 py-3.5 font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800 disabled:opacity-60 max-sm:w-full max-sm:justify-center"
          >
            <SproutIcon /> {busy === 'sketch' ? 'Creating…' : canResearch ? 'Create and research' : 'Create my tree'}
          </button>
          {named && !canResearch && (
            <p className="max-w-sm text-sm leading-snug text-gray-600 dark:text-gray-300">
              Living people are never looked up. Add a parent or grandparent who has died to start research right away.
            </p>
          )}
        </div>
      </form>

      <p className="mt-6 text-[15px] leading-relaxed text-gray-700 dark:text-gray-300">
        Rather start from photos, letters, or a story?{' '}
        <TextButton disabled={!!busy} onClick={() => void make('material', async (userId) => `/tree/${await createTree(userId, { name: 'My Family Tree', description: '' })}/add`)}>Add what you have</TextButton>
      </p>

      <section className="mt-14">
        <h2 className="text-3xl tracking-tight text-gray-900 dark:text-gray-100">Or watch a famous family grow</h2>
        <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-gray-600 dark:text-gray-300">
          These lines are well documented, so the tree fills in while you look.
        </p>
        <ul className="mt-6 grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 lg:grid-cols-6">
          {FAMOUS_FAMILIES.map((person) => {
            const name = `${person.first} ${person.last}`;
            return (
              <li key={name}>
                <button type="button" disabled={!!busy} onClick={() => void open(name, famousPlan(person))} className="group block w-full text-left disabled:opacity-60">
                  <CommonsPortrait file={person.image} name={name} className="aspect-[4/5] w-full rounded-2xl" />
                  <span className="mt-2.5 block font-serif text-lg leading-tight text-gray-900 group-hover:underline dark:text-gray-100">{busy === name ? 'Opening…' : name}</span>
                  <span className="mt-0.5 block text-xs text-gray-600 dark:text-gray-400">{person.what}, {person.born.slice(-4)}–{person.died.slice(-4)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <p className="mt-14 text-sm leading-relaxed text-gray-600 dark:text-gray-300">
        Coming from Ancestry, MyHeritage or another app?{' '}
        <TextButton disabled={!!busy} onClick={() => void make('import', async (userId) => `/tree/${await createTree(userId, { name: 'My Family Tree', description: '' })}?import=1`)}>Import a GEDCOM file</TextButton>
        , or <TextButton disabled={!!busy} onClick={onEmptyTree}>start with an empty tree</TextButton>.
      </p>
    </div>
  );
}

const TextButton = (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" className="font-medium text-emerald-800 underline underline-offset-2 hover:text-emerald-950 disabled:opacity-60 dark:text-emerald-300 dark:hover:text-emerald-100" {...props} />
);
