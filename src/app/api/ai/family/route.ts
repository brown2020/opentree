import type { NextRequest } from 'next/server';
import { getCreditSettings } from '@/lib/credits/config';
import { getResearcherConfig } from '@/lib/researcher/config';
import { firestoreUsageStore } from '@/lib/server/aiServerDeps';
import { firestoreCreditStore } from '@/lib/server/creditStore';
import { familyRequestSchema, handleFamilyRequest } from '@/lib/server/family/service';
import { adminDb } from '@/lib/server/firebaseAdmin';
import { requireResearcher, withinRateLimit } from '@/lib/server/research/access';
import { json, serverError } from '@/lib/server/routeJson';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Read what a family brings, restore a photograph, or make something from the tree. Nothing is stored here. */
export async function POST(request: NextRequest) {
  const user = await requireResearcher(request);
  if (!user) return json({ status: 401, body: { code: 'unauthorized', message: 'Sign in with a verified email address first.' } });
  if (!withinRateLimit(`ai-family:${user.uid}`, 40)) return json({ status: 429, body: { code: 'rate_limited', message: 'Too many requests. Wait a minute and try again.' } });
  const config = getResearcherConfig();
  if (!config.enabled) return json({ status: 503, body: { code: 'disabled', message: 'Reading with AI is not set up on this server. You can still add people, photos, and documents by hand.' } });
  const form = await request.formData().catch(() => null);
  const field = form?.get('request');
  let body: unknown = null;
  try { body = typeof field === 'string' ? JSON.parse(field) : null; } catch { /* reported below */ }
  const parsed = familyRequestSchema.safeParse(body);
  if (!parsed.success) return json({ status: 400, body: { code: 'invalid', message: 'That request is not valid.' } });
  const file = form?.get('file');
  try {
    const db = adminDb();
    const result = await handleFamilyRequest(user.uid, parsed.data, file instanceof Blob ? new Uint8Array(await file.arrayBuffer()) : null, {
      db, config, usage: firestoreUsageStore(db), credits: firestoreCreditStore(getCreditSettings().freeCredits, db),
    });
    if (!result.ok) return json({ status: result.status, body: result.body });
    const { value, charged, balance } = result;
    if ('file' in value) {
      const { bytes, mediaType } = value.file;
      // Streamed, because a finished picture can be larger than an ordinary response may be.
      const stream = new ReadableStream<Uint8Array>({ start(c) { for (let i = 0; i < bytes.length; i += 65_536) c.enqueue(bytes.slice(i, i + 65_536)); c.close(); } });
      return new Response(stream, { headers: { 'Content-Type': mediaType, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Credits-Charged': String(charged), 'X-Credits-Balance': String(balance) } });
    }
    return json({ status: 200, body: { ...value, charged, balance } });
  } catch (error) {
    return serverError(error, 'Reading family material');
  }
}
