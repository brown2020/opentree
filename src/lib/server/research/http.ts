/**
 * Outbound requests for the research sources. Only the hosts below can be
 * reached, over HTTPS, without following redirects to anywhere else, so no
 * caller-supplied value can turn the server into a proxy for another address.
 */

const ALLOWED_HOSTS = new Set([
  'www.wikidata.org',
  'query.wikidata.org',
  'en.wikipedia.org',
  'commons.wikimedia.org',
  'upload.wikimedia.org',
  'thumb.wikimedia.org',
  'api.openarchieven.nl',
  'archive.org',
  'api.familysearch.org',
  'ident.familysearch.org',
  'apibeta.familysearch.org',
  'identbeta.familysearch.org',
]);

export const USER_AGENT = 'OpenTree/0.4 (https://github.com/brown2020/opentree; open-source family tree app)';

export class SourceError extends Error {
  constructor(readonly host: string, readonly status: number, message: string) {
    super(message);
    this.name = 'SourceError';
  }
}

export function assertAllowedUrl(input: string | URL): URL {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !ALLOWED_HOSTS.has(url.hostname)) {
    throw new SourceError(url.hostname, 0, `Host not allowed: ${url.hostname}`);
  }
  return url;
}

interface HostPolicy {
  /** Requests in flight at once from this server instance. */
  concurrency: number;
  /** Minimum gap between request starts, for hosts that publish a rate limit. */
  gapMs: number;
}

const POLICY: Record<string, HostPolicy> = {
  'www.wikidata.org': { concurrency: 3, gapMs: 40 },
  'query.wikidata.org': { concurrency: 2, gapMs: 100 },
  // Open Archives allows 4 requests per second per IP address.
  'api.openarchieven.nl': { concurrency: 1, gapMs: 270 },
  'archive.org': { concurrency: 1, gapMs: 300 },
};
const DEFAULT_POLICY: HostPolicy = { concurrency: 3, gapMs: 60 };

interface HostState { active: number; nextAt: number; waiting: (() => void)[] }
const hosts = new Map<string, HostState>();

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function acquire(host: string): Promise<() => void> {
  const policy = POLICY[host] ?? DEFAULT_POLICY;
  const state = hosts.get(host) ?? { active: 0, nextAt: 0, waiting: [] };
  hosts.set(host, state);
  while (state.active >= policy.concurrency) await new Promise<void>((resolve) => state.waiting.push(resolve));
  state.active++;
  const now = Date.now();
  const startAt = Math.max(now, state.nextAt);
  state.nextAt = startAt + policy.gapMs;
  if (startAt > now) await sleep(startAt - now);
  return () => {
    state.active--;
    state.waiting.shift()?.();
  };
}

export interface SourceRequest {
  method?: 'GET' | 'POST';
  body?: URLSearchParams;
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxBytes?: number;
  /** Extra attempts after throttling or a server error. */
  retries?: number;
}

/** Fetch from an allow-listed source with throttling, a timeout, a size cap, and polite retries. */
export async function sourceFetch(input: string | URL, options: SourceRequest = {}): Promise<{ bytes: Uint8Array; contentType: string }> {
  const url = assertAllowedUrl(input);
  const { timeoutMs = 15_000, maxBytes = 12_000_000, retries = 2 } = options;
  for (let attempt = 0; ; attempt++) {
    const release = await acquire(url.hostname);
    let retryAfterMs = 0;
    try {
      const res = await fetch(url, {
        method: options.method ?? 'GET',
        body: options.body,
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...options.headers },
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        const declared = Number(res.headers.get('content-length') ?? 0);
        if (declared > maxBytes) throw new SourceError(url.hostname, 413, 'Response too large');
        return { bytes: await readCapped(res, maxBytes, url.hostname), contentType: res.headers.get('content-type') ?? '' };
      }
      await res.body?.cancel();
      if (attempt >= retries || (res.status !== 429 && res.status < 500)) {
        throw new SourceError(url.hostname, res.status, `${url.hostname} answered ${res.status}`);
      }
      retryAfterMs = Math.min(10_000, (Number(res.headers.get('retry-after')) || 0) * 1000);
    } catch (error) {
      if (error instanceof SourceError) throw error;
      if (attempt >= retries) {
        const timedOut = error instanceof Error && error.name === 'TimeoutError';
        throw new SourceError(url.hostname, timedOut ? 504 : 502, timedOut ? `${url.hostname} did not answer in time` : `${url.hostname} could not be reached`);
      }
    } finally {
      release();
    }
    await sleep(Math.max(retryAfterMs, 600 * 2 ** attempt));
  }
}

async function readCapped(res: Response, maxBytes: number, host: string): Promise<Uint8Array> {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new SourceError(host, 413, 'Response too large');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function sourceJson<T>(input: string | URL, options: SourceRequest = {}): Promise<T> {
  const { bytes } = await sourceFetch(input, options);
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    throw new SourceError(new URL(input).hostname, 502, 'The source returned something other than JSON');
  }
}

/** Build a URL with query parameters, skipping empty ones. */
export function withParams(base: string, params: Record<string, string | number | undefined>): URL {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
  }
  return url;
}
