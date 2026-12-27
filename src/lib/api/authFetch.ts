'use client';

import { auth } from '@/lib/firebase/config';

/** fetch() with the signed-in user's Firebase ID token, for the app's /api routes. */
export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await auth?.currentUser?.getIdToken();
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(input, { ...init, headers, cache: 'no-store' });
}

/** Parse a JSON API response into `{ ok, data }` or `{ ok: false, code, message }`. */
export async function readApi<T>(res: Response): Promise<{ ok: true; data: T } | { ok: false; code: string; message: string; data?: Record<string, unknown> }> {
  const body = (await res.json().catch(() => null)) as (T & { code?: string; message?: string }) | null;
  if (res.ok && body) return { ok: true, data: body };
  return {
    ok: false,
    code: body?.code ?? 'error',
    message: body?.message ?? 'Something went wrong. Please try again.',
    data: (body ?? undefined) as Record<string, unknown> | undefined,
  };
}
