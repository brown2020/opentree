import type { NextRequest } from 'next/server';
import { lookupSchema, type LookupRequest } from '@/lib/research/requests';
import { json } from '@/lib/server/routeJson';
import { requireResearcher, withinRateLimit } from '@/lib/server/research/access';
import { familySearchAncestry, familySearchConfig, FS_TOKEN_COOKIE, searchFamilySearch, tokenFor } from '@/lib/server/research/familysearch';
import { SourceError } from '@/lib/server/research/http';
import { familyHistories } from '@/lib/server/research/library';
import { findBirths, findMarriages } from '@/lib/server/research/openarchives';
import { famousDescendants, searchWikidata, wikidataPeople } from '@/lib/server/research/wikidata';
import { commonsPhoto, wikipediaBiography } from '@/lib/server/research/wikimedia';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function run(request: LookupRequest, familySearchToken: string | null): Promise<unknown> {
  const fs = familySearchToken ? familySearchConfig() : null;
  switch (request.op) {
    case 'people': {
      const wd = request.ids.filter((id) => id.startsWith('wd:')).map((id) => id.slice(3).toUpperCase());
      const fsIds = request.ids.filter((id) => id.startsWith('fs:')).map((id) => id.slice(3).toUpperCase()).slice(0, 5);
      const [a, ...b] = await Promise.all([
        wd.length > 0 ? wikidataPeople(wd) : [],
        ...(fs ? fsIds.map((id) => familySearchAncestry(fs, familySearchToken!, id)) : []),
      ]);
      return { people: [...a, ...b.flat()] };
    }
    case 'search': {
      const { given, surname, birthYear, deathYear } = request;
      const query = { given, surname, birthYear, deathYear };
      const [wikidata, familysearch] = await Promise.all([
        searchWikidata(query),
        // FamilySearch being down or signed out must not hide what the open sources found.
        fs ? searchFamilySearch(fs, familySearchToken!, query).catch(() => []) : [],
      ]);
      return { people: [...familysearch, ...wikidata] };
    }
    case 'photo':
      return { photo: await commonsPhoto(request.file) };
    case 'biography':
      return { biography: await wikipediaBiography(request.title) };
    case 'marriages':
      return { records: await findMarriages(request.groom, request.bride, request.from, request.to) };
    case 'births':
      return { records: await findBirths(request.child, request.from, request.to, request.place) };
    case 'library':
      return { leads: await familyHistories(request.surname) };
    case 'descendants':
      return { people: await famousDescendants(request.id) };
  }
}

/** Read-only lookups in public genealogy sources for signed-in users. */
export async function POST(request: NextRequest) {
  const user = await requireResearcher(request);
  if (!user) return json({ status: 401, body: { code: 'unauthorized', message: 'Sign in with a verified email address to research.' } });
  if (!withinRateLimit(user.uid)) return json({ status: 429, body: { code: 'rate_limited', message: 'Too many lookups at once. Research will continue shortly.' } });
  const parsed = lookupSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ status: 400, body: { code: 'bad_request', message: 'That lookup is not valid.' } });
  try {
    const token = tokenFor(request.cookies.get(FS_TOKEN_COOKIE)?.value, user.uid);
    return json({ status: 200, body: await run(parsed.data, token) });
  } catch (error) {
    if (error instanceof SourceError) {
      return json({ status: 502, body: { code: 'source_unavailable', message: `${error.message}. Research will try again.` } });
    }
    console.error('Research lookup failed', error instanceof Error ? error.message : error);
    return json({ status: 500, body: { code: 'server_error', message: 'Something went wrong. Please try again.' } });
  }
}
