import { z } from 'zod';
import type { AiContext } from '@/lib/ai/context';
import { checkGrounding } from '@/lib/ai/grounding';

/**
 * A picture book for children about someone in the family. It is made up
 * around things that are true, so it always says which is which.
 */

export const storybookSchema = z.object({
  title: z.string().max(90),
  look: z.string().max(700).describe('How the main character and the setting look on every page: age, hair, clothes of the time, colours. Used for all the pictures.'),
  pages: z.array(z.object({
    text: z.string().max(450).describe('Two to four short sentences to read aloud.'),
    picture: z.string().max(450).describe('What the picture shows. No writing in it.'),
  })).min(6).max(8),
  true_parts: z.array(z.object({ text: z.string().max(220).describe('One true thing the story rests on, in plain words.'), facts: z.array(z.string().max(8)).describe('The F or N numbers that say so.') })).max(8),
});
export type RawStorybook = z.infer<typeof storybookSchema>;

export interface StoryPage { text: string; picture: string }
export interface StoryDraft {
  title: string;
  look: string;
  pages: StoryPage[];
  /** What the tree really says, checked against it. */
  truths: string[];
  /** Names and years in the story that are not in the tree. */
  invented: string[];
}
export interface SavedStorybook extends Omit<StoryDraft, 'look' | 'pages'> {
  id: string;
  personId: string;
  personName: string;
  pages: { text: string; url: string | null; path: string | null }[];
  createdAt: number;
}

export const STORY_LABEL = 'A made-up story about a real person. Words and pictures by AI.';

/** Keep only the "true" parts the tree supports, and name what was invented. */
export function checkStorybook(raw: RawStorybook, context: AiContext): StoryDraft {
  const known = new Set([...context.facts, ...context.notes].map((f) => f.id));
  const truths = raw.true_parts.filter((t) => t.facts.some((f) => known.has(f)) && checkGrounding(t.text, context).unverified.length === 0).map((t) => t.text);
  return { title: raw.title, look: raw.look, pages: raw.pages, truths, invented: checkGrounding(raw.pages.map((p) => p.text).join('\n'), context).unverified.slice(0, 12) };
}
