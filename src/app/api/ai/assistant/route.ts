import { NextRequest, NextResponse } from 'next/server';
import { getAiConfig } from '@/lib/ai/config';
import { runAssistant } from '@/lib/ai/assistant';
import { fakeModel } from '@/lib/ai/fakeModel';
import { serverAssistantDeps } from '@/lib/server/aiServerDeps';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_BODY_BYTES = 20_000;

export async function POST(request: NextRequest) {
  const config = getAiConfig();
  if (!config.enabled) {
    return NextResponse.json({ code: 'disabled', message: config.reason }, { status: 503 });
  }
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return NextResponse.json({ code: 'bad_request', message: 'The request is too large.' }, { status: 413 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ code: 'bad_request', message: 'The request was not valid JSON.' }, { status: 400 });
  }

  try {
    const deps = serverAssistantDeps(config);
    if (config.fakeModel) deps.modelFor = fakeModel;
    const res = await runAssistant(request.headers.get('authorization'), body, deps);
    const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
    if ('retryAfterSeconds' in res.body && res.body.retryAfterSeconds) headers['Retry-After'] = String(res.body.retryAfterSeconds);
    return NextResponse.json(res.body, { status: res.status, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('AI assistant failed', message);
    const misconfigured = /credential|private key|PEM|service account/i.test(message);
    return NextResponse.json(
      {
        code: misconfigured ? 'server_misconfigured' : 'server_error',
        message: misconfigured
          ? 'The AI assistant is misconfigured on this server (Firebase Admin credentials). See docs/AI_ASSISTANT.md.'
          : 'The AI assistant hit an unexpected error. Please try again.',
      },
      { status: 500 }
    );
  }
}
