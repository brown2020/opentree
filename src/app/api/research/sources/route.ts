import type { NextRequest } from 'next/server';
import { json } from '@/lib/server/routeJson';
import { requireResearcher } from '@/lib/server/research/access';
import { familySearchConfig, FS_TOKEN_COOKIE, tokenFor } from '@/lib/server/research/familysearch';
import { wikidataReachable } from '@/lib/server/research/wikidata';
import type { SourceStatus } from '@/lib/research/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** What each research source can do right now, including what is not set up. */
export async function GET(request: NextRequest) {
  const user = await requireResearcher(request);
  if (!user) return json({ status: 401, body: { code: 'unauthorized', message: 'Sign in to continue.' } });
  const fs = familySearchConfig();
  const connected = fs ? tokenFor(request.cookies.get(FS_TOKEN_COOKIE)?.value, user.uid) !== null : false;
  const wikimedia = (await wikidataReachable()) ? 'ready' : 'unavailable';
  const sources: SourceStatus[] = [
    { id: 'wikidata', name: 'Wikidata', provides: 'Linked families, dates, and places', url: 'https://www.wikidata.org', state: wikimedia },
    { id: 'openarchives', name: 'Open Archives', provides: 'Dutch and Belgian birth and marriage records', url: 'https://www.openarchieven.nl/?lang=en', state: 'ready' },
    { id: 'wikipedia', name: 'Wikipedia', provides: 'Life stories', url: 'https://en.wikipedia.org', state: wikimedia },
    { id: 'commons', name: 'Wikimedia Commons', provides: 'Freely licensed portraits', url: 'https://commons.wikimedia.org', state: wikimedia },
    { id: 'internetarchive', name: 'Internet Archive', provides: 'Published family histories', url: 'https://archive.org', state: 'ready' },
    {
      id: 'familysearch', name: 'FamilySearch Family Tree', provides: 'Shared branches going back many generations', url: 'https://www.familysearch.org',
      state: !fs ? 'needs-setup' : connected ? 'ready' : 'connect',
      detail: !fs ? 'FamilySearch has to approve OpenTree before it can be used here.' : connected ? undefined : 'Sign in to FamilySearch to include its shared tree.',
    },
  ];
  return json({ status: 200, body: { sources } });
}
