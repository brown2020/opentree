import { z } from 'zod';
import type { DocumentType, Gender } from '@/lib/types';

/**
 * What a family brings: photographs, letters, papers, and what people
 * remember. A model reads each piece; nothing enters the tree until someone
 * in the family has looked at what it read.
 */

export const MATERIAL_KINDS = ['photo', 'letter', 'obituary', 'family_tree', 'birth_record', 'marriage_record', 'death_record', 'census', 'military', 'immigration', 'gravestone', 'newspaper', 'diary', 'memories', 'other'] as const;
export type MaterialKind = (typeof MATERIAL_KINDS)[number];

export const KIND_LABEL: Record<MaterialKind, string> = {
  photo: 'Photograph', letter: 'Letter', obituary: 'Obituary', family_tree: 'Family tree on paper', birth_record: 'Birth record', marriage_record: 'Marriage record', death_record: 'Death record',
  census: 'Census page', military: 'Military record', immigration: 'Immigration record', gravestone: 'Gravestone', newspaper: 'Newspaper cutting', diary: 'Diary', memories: 'Family memories', other: 'Family paper',
};
export const DOCUMENT_TYPE: Partial<Record<MaterialKind, DocumentType>> = {
  birth_record: 'birth_certificate', marriage_record: 'marriage_certificate', death_record: 'death_certificate', census: 'census', military: 'military', immigration: 'immigration',
};

/** What the first reader sees on the page or in the picture. */
export const lookSchema = z.object({
  kind: z.enum(MATERIAL_KINDS),
  title: z.string().max(120).describe('A short plain title, e.g. "Letter from Anna to her brother" or "Wedding portrait of a couple".'),
  date: z.string().max(60).describe('The date written on it, GEDCOM style ("12 MAR 1904", "1904", "ABT 1900" when judged from clothing or style). Empty if there is nothing to go on.'),
  about: z.string().max(600).describe('For a photograph: what can be seen, without saying who anyone is. For a document: what it is, in one or two sentences.'),
  language: z.string().max(40).describe('Language of the writing, in English. Empty if there is no writing.'),
  transcription: z.string().max(15000).describe('All writing, exactly as written, in its own language and spelling. Include writing on the back, captions, and stamps. For a drawn family tree, write one line per person and say in words how the lines join them. [illegible] and [word?] mark what cannot be read. Empty if there is no writing.'),
  translation: z.string().max(15000).describe('A faithful English translation when the writing is not in English. Otherwise empty.'),
});
export type Look = z.infer<typeof lookSchema>;

const FACT_TAGS = ['BIRT', 'BAPM', 'DEAT', 'BURI', 'RESI', 'OCCU', 'IMMI', 'EMIG', 'EDUC', 'RELI', 'MILI', 'EVEN'] as const;

/** Who and what a text tells about, each with the words it rests on. */
export const peopleSchema = z.object({
  people: z.array(z.object({
    ref: z.string().max(6).describe('P1, P2, and so on.'),
    given: z.string().max(100).describe('Given names as written. Empty for the writer or speaker when the text never says their name.'),
    surname: z.string().max(100).describe('Surname at birth if the text gives it, otherwise the surname used. Empty if the text does not give or clearly imply one. A child has the father’s surname only if the text supports it.'),
    married_name: z.string().max(100).describe('A married surname, when the text gives both. Otherwise empty.'),
    sex: z.enum(['male', 'female', 'unknown']),
    is_teller: z.boolean().describe('True only for the person who wrote or spoke this text.'),
    living: z.enum(['yes', 'no', 'unknown']).describe('"no" when the text says or plainly implies they have died; "yes" when it speaks of them as alive now.'),
    quote: z.string().max(400).describe('Exact words that name this person.'),
    facts: z.array(z.object({
      tag: z.enum(FACT_TAGS),
      value: z.string().max(400).describe('The occupation, or one sentence about an event. Empty for birth and death.'),
      date: z.string().max(60).describe('GEDCOM style. Only what the text supports; ABT for a year worked out from an age. Empty if none.'),
      place: z.string().max(200).describe('As written, most specific first. Empty if none.'),
      quote: z.string().max(400).describe('Exact words that say this.'),
    })).max(12),
  })).max(60),
  links: z.array(z.object({
    relation: z.enum(['parent', 'spouse', 'sibling']).describe('"parent": a is the mother or father of b.'),
    a: z.string().max(6),
    b: z.string().max(6),
    quote: z.string().max(400).describe('Exact words that say this.'),
    sure: z.boolean().describe('False when the text only suggests it.'),
    marriage_date: z.string().max(60).describe('For spouses, if given. Otherwise empty.'),
    marriage_place: z.string().max(200).describe('For spouses, if given. Otherwise empty.'),
  })).max(120),
  unclear: z.array(z.string().max(250)).max(8).describe('Things worth asking a relative about: who "Grandma" was, which of two brothers is meant. Written as short questions.'),
});
export type RawPeople = z.infer<typeof peopleSchema>;

export interface ReadFact { tag: string; value?: string; date?: string; place?: string; quote: string }
export interface ReadPerson {
  ref: string;
  given: string;
  surname: string;
  marriedName?: string;
  gender: Gender;
  teller: boolean;
  living: 'yes' | 'no' | 'unknown';
  quote: string;
  facts: ReadFact[];
}
export interface ReadLink { relation: 'parent' | 'spouse' | 'sibling'; a: string; b: string; quote: string; sure: boolean; marriageDate?: string; marriagePlace?: string }

/** One piece of material after both readings and the checks in `reading.ts`. */
export interface Reading {
  kind: MaterialKind;
  title: string;
  date?: string;
  about: string;
  language: string;
  text: string;
  translation?: string;
  people: ReadPerson[];
  links: ReadLink[];
  unclear: string[];
}

export const MAX_TEXT = 15_000;
/** Vercel refuses request bodies over 4.5 MB, so larger files are made smaller for reading. The original is what gets kept. */
export const MAX_READ_BYTES = 4_000_000;
export const READABLE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];

/** Long memories are read in parts, cut between sentences so that none is lost or broken. */
export function splitText(text: string, max = MAX_TEXT): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const window = rest.slice(0, max);
    const cut = [window.lastIndexOf('\n\n'), Math.max(...['. ', '! ', '? ', '\n'].map((end) => window.lastIndexOf(end))) + 1, window.lastIndexOf(' ')].find((at) => at > max / 2) ?? max;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return rest ? [...parts, rest] : parts;
}
