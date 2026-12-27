import { NextResponse, type NextRequest } from 'next/server';
import { json } from '@/lib/server/routeJson';
import { requireResearcher } from '@/lib/server/research/access';
import { beginSignIn, familySearchConfig, FS_STATE_COOKIE } from '@/lib/server/research/familysearch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Start a FamilySearch sign-in; the browser then goes to the returned FamilySearch page. */
export async function POST(request: NextRequest) {
  const user = await requireResearcher(request);
  if (!user) return json({ status: 401, body: { code: 'unauthorized', message: 'Sign in to continue.' } });
  const config = familySearchConfig();
  if (!config) return json({ status: 503, body: { code: 'not_configured', message: 'FamilySearch is not set up on this server.' } });
  const body = (await request.json().catch(() => ({}))) as { returnTo?: unknown };
  const redirectUri = config.redirectUri ?? `${request.nextUrl.origin}/api/research/familysearch/callback`;
  const { url, cookie } = beginSignIn(config, user.uid, redirectUri, typeof body.returnTo === 'string' ? body.returnTo : undefined);
  const response = NextResponse.json({ url }, { headers: { 'Cache-Control': 'no-store' } });
  response.cookies.set(FS_STATE_COOKIE, cookie, {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/api/research/familysearch', maxAge: 600,
  });
  return response;
}
