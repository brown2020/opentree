import { NextResponse } from 'next/server';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** JSON response for a framework-free handler result. */
export function json(result: { status: number; body: unknown }) {
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}

/** Turn unexpected errors into a clear JSON error; missing admin credentials get their own message. */
export function serverError(error: unknown, what: string) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`${what} failed`, message);
  const misconfigured = /credential|private key|PEM|service account/i.test(message);
  return NextResponse.json(
    misconfigured
      ? { code: 'server_misconfigured', message: 'Credits are unavailable: Firebase Admin credentials are not configured on this server.' }
      : { code: 'server_error', message: 'Something went wrong. Please try again.' },
    { status: misconfigured ? 503 : 500, headers: NO_STORE }
  );
}
