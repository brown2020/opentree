import { gedcomDateStringYear } from '@/lib/gedcom/date';
import { LIVING_YEARS } from '@/lib/gedcom/living';
import { splitDisplayName } from '@/lib/research/names';
import { personSchema, type PersonSchemaFormData } from '@/lib/utils/validation';

/** Positions in a new family's sketch: `self`, then f(ather)/m(other) at each step up. */
export const SLOTS = ['self', 'f', 'm', 'ff', 'fm', 'mf', 'mm'] as const;
export type Slot = (typeof SLOTS)[number];

export interface SketchEntry {
  name: string;
  born: string;
  /** True even when the year is not known. */
  hasDied: boolean;
  died: string;
}

export type Sketch = Record<Slot, SketchEntry>;

const emptyEntry = (): SketchEntry => ({ name: '', born: '', hasDied: false, died: '' });
export const emptySketch = (): Sketch => ({ self: emptyEntry(), f: emptyEntry(), m: emptyEntry(), ff: emptyEntry(), fm: emptyEntry(), mf: emptyEntry(), mm: emptyEntry() });

export const parentsOf = (slot: Slot): [Slot, Slot] | null =>
  slot === 'self' ? ['f', 'm'] : slot.length === 1 ? [`${slot}f` as Slot, `${slot}m` as Slot] : null;

const childOf = (slot: Slot): Slot | null => (slot === 'self' ? null : slot.length === 1 ? 'self' : (slot[0] as Slot));

export interface SketchPlan {
  treeName: string;
  people: { slot: Slot; data: PersonSchemaFormData }[];
  links: { type: 'parent-child' | 'spouse'; from: Slot; to: Slot }[];
  /** True when someone on the line has died, so research has a place to begin. */
  canResearch: boolean;
}

export type SketchErrors = Partial<Record<Slot, string>>;

/** Turn the sketch into people and links to save, or say what needs fixing and where. */
export function planSketch(sketch: Sketch, now = new Date()): { plan: SketchPlan } | { errors: SketchErrors } {
  const errors: SketchErrors = {};
  const people: SketchPlan['people'] = [];
  for (const slot of SLOTS) {
    const entry = sketch[slot];
    if (!entry.name.trim()) {
      if (slot === 'self') errors.self = 'Enter a first and last name';
      continue;
    }
    const child = childOf(slot);
    if (child && !sketch[child].name.trim()) continue;
    const { given, surname } = splitDisplayName(entry.name);
    if (!surname) {
      errors[slot] = 'Enter a last name too';
      continue;
    }
    const birthYear = gedcomDateStringYear(entry.born);
    const died = entry.hasDied || !!entry.died.trim() || (birthYear !== null && birthYear <= now.getFullYear() - LIVING_YEARS);
    const parsed = personSchema.safeParse({
      firstName: given,
      lastName: surname,
      gender: slot === 'self' ? 'unknown' : slot.endsWith('f') ? 'male' : 'female',
      birthDateText: entry.born.trim() || undefined,
      deathDateText: (entry.hasDied && entry.died.trim()) || undefined,
      isLiving: !died,
    });
    if (parsed.success) people.push({ slot, data: parsed.data });
    else errors[slot] = parsed.error.issues[0].message;
  }
  if (Object.keys(errors).length > 0) return { errors };

  const has = new Set(people.map((p) => p.slot));
  const links: SketchPlan['links'] = [];
  for (const slot of has) {
    const child = childOf(slot);
    if (child) links.push({ type: 'parent-child', from: slot, to: child });
    const parents = parentsOf(slot);
    if (parents && parents.every((p) => has.has(p))) links.push({ type: 'spouse', from: parents[0], to: parents[1] });
  }
  return {
    plan: {
      treeName: `The ${people[0].data.lastName} Family`.slice(0, 100),
      people,
      links,
      canResearch: people.some((p) => !p.data.isLiving),
    },
  };
}

export interface FamousFamily {
  first: string;
  last: string;
  gender: 'male' | 'female';
  born: string;
  died: string;
  birthPlace: string;
  what: string;
  /** Portrait on Wikimedia Commons. */
  image: string;
}

/** People whose recorded lines go back many generations, for a first look at what research does. */
export const FAMOUS_FAMILIES: readonly FamousFamily[] = [
  { first: 'Henry Wadsworth', last: 'Longfellow', gender: 'male', born: '27 FEB 1807', died: '24 MAR 1882', birthPlace: 'Portland, Maine, United States', what: 'Poet', image: 'Henry Wadsworth Longfellow - Project Gutenberg eText 16786.jpg' },
  { first: 'Emily', last: 'Dickinson', gender: 'female', born: '10 DEC 1830', died: '15 MAY 1886', birthPlace: 'Amherst, Massachusetts, United States', what: 'Poet', image: 'Emily Dickinson daguerreotype (Restored, cropped, blown up, sepia).jpg' },
  { first: 'Humphrey', last: 'Bogart', gender: 'male', born: '25 DEC 1899', died: '14 JAN 1957', birthPlace: 'New York City, New York, United States', what: 'Actor', image: 'Humphrey Bogart 1945.JPG' },
  { first: 'Eleanor', last: 'Roosevelt', gender: 'female', born: '11 OCT 1884', died: '7 NOV 1962', birthPlace: 'New York City, New York, United States', what: 'Diplomat', image: 'Eleanor Roosevelt portrait 1933 (cropped).jpg' },
  { first: 'Ulysses S.', last: 'Grant', gender: 'male', born: '27 APR 1822', died: '23 JUL 1885', birthPlace: 'Point Pleasant, Ohio, United States', what: '18th US president', image: 'Ulysses S. Grant 1870-1880.jpg' },
  { first: 'John', last: 'Adams', gender: 'male', born: '30 OCT 1735', died: '4 JUL 1826', birthPlace: 'Braintree, Massachusetts, United States', what: '2nd US president', image: 'John Adams A18236.jpg' },
];

export const famousPlan = (person: FamousFamily): SketchPlan => ({
  treeName: `The ${person.last} Family`,
  people: [{
    slot: 'self',
    data: { firstName: person.first, lastName: person.last, gender: person.gender, isLiving: false, birthDateText: person.born, deathDateText: person.died, birthPlace: person.birthPlace },
  }],
  links: [],
  canResearch: true,
});
