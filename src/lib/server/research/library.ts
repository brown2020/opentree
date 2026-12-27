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
