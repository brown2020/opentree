import { parseArchiveRecord, personIn, type A2ARecord } from '@/lib/research/archivesParse';
import { givenNameSimilarity, surnameSimilarity } from '@/lib/research/names';
import type { ArchiveRecord } from '@/lib/research/types';
import { createCache, HOUR } from './cache';
import { sourceJson, SourceError, withParams } from './http';

const API = 'https://api.openarchieven.nl/1.1/records';
const records = createCache<ArchiveRecord | null>(3000, 24 * HOUR);

interface SearchDoc {
  identifier: string;
  archive_code: string;
  archive?: string;
  personname?: string;
  eventdate?: { year?: number };
}

/** Characters with special meaning in the search box are removed from names. */
const term = (value: string) => value.replace(/[&"$~<>%*?=+|()\-\d]/g, ' ').replace(/\s+/g, ' ').trim();

async function search(name: string, params: Record<string, string | number | undefined>): Promise<SearchDoc[]> {
  try {
    const result = await sourceJson<{ response?: { docs?: SearchDoc[] } }>(withParams(`${API}/search.json`, { name, number_show: 20, lang: 'en', ...params }));
    return result.response?.docs ?? [];
  } catch (error) {
    // A name the search syntax cannot parse is answered with 400: treat it as no results.
    if (error instanceof SourceError && error.status === 400) return [];
    throw error;
  }
}

async function load(doc: SearchDoc): Promise<ArchiveRecord | null> {
  if (!/^[a-z0-9]{2,8}$/i.test(doc.archive_code) || !/^[\w.-]{1,80}$/.test(doc.identifier)) return null;
  const key = `${doc.archive_code}:${doc.identifier}`;
  const cached = records.get(key);
  if (cached !== undefined) return cached;
  const raw = await sourceJson<A2ARecord>(withParams(`${API}/show.json`, { archive: doc.archive_code, identifier: doc.identifier, lang: 'en' }));
  const record = parseArchiveRecord(raw, { code: doc.archive_code, identifier: doc.identifier, name: doc.archive ?? doc.archive_code });
  records.set(key, record);
  return record;
}

export interface NameQuery { given: string; surname: string }

const matches = (query: NameQuery, person: { given: string; surname: string } | undefined) =>
  Boolean(person && givenNameSimilarity(query.given, person.given) >= 0.8 && surnameSimilarity(query.surname, person.surname) >= 0.8);

const MAX_RECORDS = 4;

async function loadDistinct(docs: SearchDoc[], keep: (record: ArchiveRecord) => boolean): Promise<ArchiveRecord[]> {
  const distinct = [...new Map(docs.map((d) => [`${d.archive_code}:${d.identifier}`, d])).values()].slice(0, MAX_RECORDS + 2);
  const out: ArchiveRecord[] = [];
  for (const doc of distinct) {
    const record = await load(doc);
    if (record && keep(record)) out.push(record);
    if (out.length >= MAX_RECORDS) break;
  }
  // The same marriage is often published twice (civil record and church book, or two archives).
  return [...new Map(out.map((r) => [`${r.kind}|${r.date}|${r.people.map((p) => p.surname).sort().join()}`, r])).values()];
}

/** Marriage records naming this couple as bride and groom. */
export async function findMarriages(groom: NameQuery, bride: NameQuery, from: number, to: number): Promise<ArchiveRecord[]> {
  const a = term(`${groom.given} ${groom.surname}`);
  const b = term(`${bride.given} ${bride.surname}`);
  if (a.length < 3 || b.length < 3) return [];
  const docs = await search(`${a} & ${b} ${from}-${to}`, { relationtype: 'Bruidegom' });
  return loadDistinct(docs, (r) => r.kind === 'marriage' && matches(groom, personIn(r, 'groom')) && matches(bride, personIn(r, 'bride')));
}

/** Birth and baptism records for a child of this name; `place` breaks ties between namesakes. */
export async function findBirths(child: NameQuery, from: number, to: number, place?: string): Promise<ArchiveRecord[]> {
  const name = term(`${child.given} ${child.surname}`);
  if (name.length < 3) return [];
  const docs = await search(`${name} ${from}-${to}`, { relationtype: 'Kind', eventplace: place });
  return loadDistinct(docs, (r) => r.kind === 'birth' && matches(child, personIn(r, 'child')));
}

/** Any records naming this person, for the AI researcher to read for itself. */
export async function findRecords(name: string, from?: number, to?: number): Promise<ArchiveRecord[]> {
  const query = term(name);
  if (query.length < 3) return [];
  const docs = await search(from || to ? `${query} ${from ?? 1500}-${to ?? 1960}` : query, {});
  return loadDistinct(docs, () => true);
}
