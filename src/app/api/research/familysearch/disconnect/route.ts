import { NextResponse, type NextRequest } from 'next/server';
import { json } from '@/lib/server/routeJson';
import { requireResearcher } from '@/lib/server/research/access';
import { FS_TOKEN_COOKIE } from '@/lib/server/research/familysearch';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  if (!(await requireResearcher(request))) return json({ status: 401, body: { code: 'unauthorized', message: 'Sign in to continue.' } });
  const response = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  response.cookies.delete({ name: FS_TOKEN_COOKIE, path: '/api/research' });
  return response;
}
