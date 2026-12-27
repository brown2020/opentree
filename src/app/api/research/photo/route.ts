import type { NextRequest } from 'next/server';
import { json } from '@/lib/server/routeJson';
import { requireResearcher, withinRateLimit } from '@/lib/server/research/access';
import { SourceError } from '@/lib/server/research/http';
import { commonsPhoto, fetchCommonsImage } from '@/lib/server/research/wikimedia';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Bytes of a freely licensed Commons image, so the browser can store a copy in
 * the user's own Firebase Storage. Takes a file name, not a URL: the address
 * always comes from Commons itself, after its licence has been checked.
 */
export async function GET(request: NextRequest) {
  const user = await requireResearcher(request);
  if (!user) return json({ status: 401, body: { code: 'unauthorized', message: 'Sign in to continue.' } });
  if (!withinRateLimit(user.uid)) return json({ status: 429, body: { code: 'rate_limited', message: 'Too many requests.' } });
  const file = request.nextUrl.searchParams.get('file')?.trim();
  if (!file || file.length > 300) return json({ status: 400, body: { code: 'bad_request', message: 'Missing file name.' } });
  try {
    const photo = await commonsPhoto(file);
    if (!photo) return json({ status: 404, body: { code: 'not_reusable', message: 'No freely licensed image with that name.' } });
    const { bytes, contentType } = await fetchCommonsImage(photo.imageUrl);
    return new Response(new Uint8Array(bytes), {
      headers: { 'Content-Type': contentType, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" },
    });
  } catch (error) {
    const status = error instanceof SourceError && error.status === 415 ? 415 : 502;
    return json({ status, body: { code: 'source_unavailable', message: 'The image could not be fetched.' } });
  }
}
