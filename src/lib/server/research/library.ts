import type { LibraryLead } from '@/lib/research/types';
import { createCache, HOUR } from './cache';
import { sourceJson, withParams } from './http';

const cache = createCache<LibraryLead[]>(1000, 24 * HOUR);

interface ArchiveDoc { identifier: string; title?: string | string[]; year?: string | number; creator?: string | string[] }
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Digitized family histories about a surname, free to read at the Internet Archive. */
export async function familyHistories(surname: string): Promise<LibraryLead[]> {
  const name = surname.replace(/[^\p{L}' -]/gu, '').trim();
  if (name.length < 3) return [];
  const cached = cache.get(name.toLowerCase());
  if (cached) return cached;
  const url = withParams('https://archive.org/advancedsearch.php', {
    q: `title:("${name}") AND title:(genealogy OR genealogical OR family OR descendants OR ancestry) AND mediatype:texts`,
    rows: 6, page: 1, output: 'json', sort: 'downloads desc',
  });
  for (const field of ['identifier', 'title', 'year', 'creator']) url.searchParams.append('fl[]', field);
  const result = await sourceJson<{ response?: { docs?: ArchiveDoc[] } }>(url, { retries: 1 });
  const leads = (result.response?.docs ?? [])
    .filter((d) => /^[\w.-]+$/.test(d.identifier) && first(d.title))
    .map((d): LibraryLead => ({
      title: first(d.title)!.slice(0, 200),
      url: `https://archive.org/details/${d.identifier}`,
      year: d.year ? String(d.year) : undefined,
      creator: first(d.creator)?.slice(0, 120),
      source: 'internetarchive',
    }));
  cache.set(name.toLowerCase(), leads);
  return leads;
}

export interface LibraryBook { url: string; title: string; about: string }

const words = (text: string) => text.replace(/[^\p{L}\p{N}' -]/gu, ' ').replace(/\b(AND|OR|NOT|TO)\b/g, ' ').replace(/\s+/g, ' ').trim();

/** Digitized books anyone can read in full, by title, subject, or description. */
export async function findBooks(name: string, extra?: string): Promise<LibraryBook[]> {
  const all = words(`${name} ${extra ?? ''}`);
  if (all.length < 3) return [];
  const every = all.split(' ').filter((w) => w.length > 1).map((w) => `(title:"${w}" OR subject:"${w}" OR description:"${w}")`).join(' AND ');
  const url = withParams('https://archive.org/advancedsearch.php', { q: `${every} AND mediatype:texts AND NOT access-restricted-item:true`, rows: 10, page: 1, output: 'json', sort: 'downloads desc' });
  for (const field of ['identifier', 'title', 'year', 'creator', 'description']) url.searchParams.append('fl[]', field);
  const result = await sourceJson<{ response?: { docs?: (ArchiveDoc & { description?: string | string[] })[] } }>(url, { retries: 1 });
  return (result.response?.docs ?? []).filter((d) => /^[\w.-]+$/.test(d.identifier) && first(d.title)).map((d) => ({
    url: `https://archive.org/details/${d.identifier}`,
    title: first(d.title)!.slice(0, 250),
    about: [first(d.creator), d.year, first(d.description)?.replace(/<[^>]*>/g, ' ')].filter(Boolean).join('. ').slice(0, 400),
  }));
}
