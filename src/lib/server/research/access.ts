import type { NextRequest } from 'next/server';
import { verifyFirebaseIdToken, type VerifiedUser } from '@/lib/server/verifyIdToken';

/**
 * Research routes only read public sources, so they need a verified user but
 * not the service account: tree data never passes through them.
 */
export async function requireResearcher(request: NextRequest): Promise<VerifiedUser | null> {
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!token || !projectId) return null;
  try {
    const user = await verifyFirebaseIdToken(token, { projectId });
    return user.emailVerified ? user : null;
  } catch {
    return null;
  }
}

const WINDOW_MS = 60_000;
const windows = new Map<string, { start: number; count: number }>();

/** Requests per user per minute on this server instance; keeps one user from exhausting shared source limits. */
export function withinRateLimit(uid: string, limit = 240, now = Date.now()): boolean {
  const current = windows.get(uid);
  if (!current || now - current.start >= WINDOW_MS) {
    if (windows.size > 5000) windows.clear();
    windows.set(uid, { start: now, count: 1 });
    return true;
  }
  current.count++;
  return current.count <= limit;
}
