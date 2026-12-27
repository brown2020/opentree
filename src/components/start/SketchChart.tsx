'use client';

import { parentsOf, type Sketch, type SketchEntry, type SketchErrors, type Slot } from '@/lib/tree/familySketch';

const LABELS: Record<Slot, string> = {
  self: 'You, or anyone you want to begin with',
  f: 'Father',
  m: 'Mother',
  ff: 'Father’s father',
  fm: 'Father’s mother',
  mf: 'Mother’s father',
  mm: 'Mother’s mother',
};

interface ChartProps {
  sketch: Sketch;
  errors: SketchErrors;
  onChange: (slot: Slot, entry: SketchEntry) => void;
}

/** A small pedigree you type into. Naming someone opens the places for their parents. */
export function SketchChart(props: ChartProps) {
  return <Branch slot="self" {...props} />;
}

function Branch({ slot, ...props }: ChartProps & { slot: Slot }) {
  const parents = props.sketch[slot].name.trim() ? parentsOf(slot) : null;
  return (
    <div className="lg:flex lg:items-center">
      <Entry slot={slot} entry={props.sketch[slot]} error={props.errors[slot]} onChange={(entry) => props.onChange(slot, entry)} />
      {parents && (
        <ul className="ml-4 border-l-2 border-gray-300 lg:grid lg:auto-rows-fr motion-safe:animate-[rise_.35s_ease-out] lg:ml-0 lg:border-l-0 dark:border-gray-600">
          {parents.map((parent, i) => (
            <li key={parent} className={`relative pt-3 lg:flex lg:items-center pl-5 lg:py-2 lg:pl-10
              before:absolute before:left-0 before:top-11 before:w-5 before:border-t-2 before:border-gray-300 lg:before:top-1/2 lg:before:left-5 dark:before:border-gray-600
              lg:after:absolute lg:after:left-5 lg:after:border-l-2 lg:after:border-gray-300 dark:lg:after:border-gray-600
              ${i === 0 ? 'lg:after:top-1/2 lg:after:bottom-0' : 'lg:after:top-0 lg:after:bottom-1/2'}`}>
              {i === 0 && <span aria-hidden className="absolute left-0 -bottom-px hidden w-5 border-t-2 border-gray-300 lg:block dark:border-gray-600" />}
              <Branch slot={parent} {...props} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const field = 'rounded-lg bg-gray-100 px-2.5 py-1.5 text-sm placeholder:text-gray-500 focus:outline-2 focus:outline-emerald-600 dark:bg-gray-700 dark:placeholder:text-gray-400';

function Entry({ slot, entry, error, onChange }: { slot: Slot; entry: SketchEntry; error?: string; onChange: (entry: SketchEntry) => void }) {
  const id = `sketch-${slot}`;
  const set = (change: Partial<SketchEntry>) => onChange({ ...entry, ...change });
  const named = entry.name.trim().length > 0;
  return (
    <div className={`rounded-2xl border bg-white px-4 py-3 text-gray-900 focus-within:border-emerald-600 dark:bg-gray-800 dark:text-gray-100 ${slot === 'self' ? 'lg:w-80' : 'lg:w-72'} ${error ? 'border-red-600' : named ? 'border-gray-200 shadow-sm dark:border-gray-700' : 'border-dashed border-gray-300 dark:border-gray-600'}`}>
      <label htmlFor={id} className="block text-xs text-gray-600 dark:text-gray-400">{LABELS[slot]}</label>
      <input
        id={id}
        value={entry.name}
        onChange={(e) => set({ name: e.target.value })}
        placeholder={slot === 'self' || slot.endsWith('f') ? 'First and last name' : 'Name at birth'}
        autoComplete="off"
        maxLength={100}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        className="w-full bg-transparent py-0.5 font-serif text-xl outline-none placeholder:font-sans placeholder:text-base placeholder:text-gray-500 dark:placeholder:text-gray-400"
      />
      {named && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input aria-label={`${entry.name}: born`} value={entry.born} onChange={(e) => set({ born: e.target.value })} placeholder="Born" maxLength={100} autoComplete="off" className={`${field} w-24`} />
          {entry.hasDied && (
            <input aria-label={`${entry.name}: died`} value={entry.died} onChange={(e) => set({ died: e.target.value })} placeholder="Died" maxLength={100} autoComplete="off" className={`${field} w-24`} />
          )}
          <label className="flex cursor-pointer items-center gap-1.5 text-sm text-gray-600 dark:text-gray-300">
            <input type="checkbox" checked={entry.hasDied} onChange={(e) => set({ hasDied: e.target.checked, died: e.target.checked ? entry.died : '' })} className="size-4 accent-emerald-700" />
            Has died
          </label>
        </div>
      )}
      {error && <p id={`${id}-error`} className="mt-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
    </div>
  );
}
