import { z } from 'zod';

const name = z.string().trim().min(1).max(120);
const year = z.number().int().min(1).max(2100);
const person = z.object({ given: name, surname: name });

/** Every lookup the browser may ask the research API for. */
export const lookupSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('people'), ids: z.array(z.string().regex(/^(wd:Q\d{1,12}|fs:[A-Z0-9-]{4,12})$/i)).min(1).max(50) }),
  z.object({ op: z.literal('search'), given: name, surname: name, birthYear: year.optional(), deathYear: year.optional() }),
  z.object({ op: z.literal('photo'), file: z.string().trim().min(1).max(300) }),
  z.object({ op: z.literal('biography'), title: z.string().trim().min(1).max(300) }),
  z.object({ op: z.literal('marriages'), groom: person, bride: person, from: year, to: year }),
  z.object({ op: z.literal('births'), child: person, from: year, to: year, place: z.string().trim().max(120).optional() }),
  z.object({ op: z.literal('library'), surname: name }),
  z.object({ op: z.literal('descendants'), id: z.string().regex(/^Q\d{1,12}$/) }),
]);

export type LookupRequest = z.infer<typeof lookupSchema>;
