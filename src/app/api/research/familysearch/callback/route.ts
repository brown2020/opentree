import { NextResponse, type NextRequest } from 'next/server';
import { exchangeCode, familySearchConfig, FS_STATE_COOKIE, FS_TOKEN_COOKIE, FS_TOKEN_MAX_AGE, packToken, readPending } from '@/lib/server/research/familysearch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** FamilySearch returns here with a one-time code; the access token stays in an httpOnly cookie. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const config = familySearchConfig();
  const pending = readPending(request.cookies.get(FS_STATE_COOKIE)?.value, params.get('state'));
  const destination = new URL(pending?.returnTo ?? '/', request.nextUrl.origin);
  const code = params.get('code');
  let token: string | null = null;
  if (config && pending && code) {
    const redirectUri = config.redirectUri ?? `${request.nextUrl.origin}/api/research/familysearch/callback`;
    token = await exchangeCode(config, code, pending.verifier, redirectUri).catch(() => null);
  }
  destination.searchParams.set('familysearch', token ? 'connected' : 'failed');
  const response = NextResponse.redirect(destination, 303);
  response.cookies.delete({ name: FS_STATE_COOKIE, path: '/api/research/familysearch' });
  if (token && pending) {
    response.cookies.set(FS_TOKEN_COOKIE, packToken(pending.uid, token), {
      httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/api/research', maxAge: FS_TOKEN_MAX_AGE,
    });
  }
  return response;
}
