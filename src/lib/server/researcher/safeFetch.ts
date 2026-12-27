import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import type { Readable } from 'node:stream';

/**
 * Reads public web pages chosen by an AI model, so nothing about the address
 * is trusted. The server only ever connects to public internet addresses, and
 * the check runs on the address actually connected to, so neither a redirect
 * nor a changing DNS answer can reach an internal one.
 */

export const RESEARCH_AGENT = 'OpenTreeResearch/1.0 (+https://github.com/brown2020/opentree; family history research)';
const ROBOTS_NAME = 'opentreeresearch';

export class PageError extends Error {
  constructor(readonly code: 'blocked' | 'private' | 'robots' | 'refused' | 'missing' | 'too-large' | 'timeout' | 'failed' | 'type', message: string) {
    super(message);
    this.name = 'PageError';
  }
}

const blocked = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked.addSubnet(net, bits, 'ipv4');
// Only 2000::/3 is public IPv6; these ranges inside it can carry or stand for something else.
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) blocked.addSubnet(net, bits, 'ipv6');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family === 6) return globalV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
  return false;
}

/** Sites that need an account, sell access, or do not allow automated reading. They are named to the user, never opened. */
const OFF_LIMITS = [
  'ancestry.com', 'ancestry.co.uk', 'ancestry.ca', 'ancestry.com.au', 'ancestry.de', 'ancestry.fr', 'ancestry.it', 'ancestry.se', 'ancestry.mx', 'rootsweb.com', 'fold3.com', 'newspapers.com',
  'findagrave.com', 'myheritage.com', 'geni.com', 'familysearch.org', 'findmypast.com', 'findmypast.co.uk', 'findmypast.ie', 'findmypast.com.au', 'britishnewspaperarchive.co.uk',
  'genealogybank.com', 'newspaperarchive.com', 'americanancestors.org', 'thegenealogist.co.uk', 'geneanet.org', 'filae.com', 'arkivdigital.se', 'arkivdigital.net', 'archives.com', 'legacy.com',
  'whitepages.com', 'spokeo.com', 'beenverified.com', 'truepeoplesearch.com', 'fastpeoplesearch.com', 'intelius.com', 'radaris.com', 'peoplefinders.com', 'mylife.com', 'instantcheckmate.com',
  'facebook.com', 'instagram.com', 'linkedin.com', 'x.com', 'twitter.com', 'tiktok.com', 'pinterest.com', 'reddit.com', 'jstor.org',
];
export const isOffLimits = (hostname: string) => OFF_LIMITS.some((site) => hostname === site || hostname.endsWith(`.${site}`));

/** Parse and check an address before anything is opened. */
export function checkedUrl(input: string | URL): URL {
  let url: URL;
  try { url = new URL(input); } catch { throw new PageError('blocked', 'That is not a web address.'); }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new PageError('blocked', 'Only web pages can be opened.');
  if (url.username || url.password) throw new PageError('blocked', 'Addresses with a login in them are not opened.');
  if (url.port && url.port !== '80' && url.port !== '443') throw new PageError('blocked', 'Only standard web ports are opened.');
  const literal = host.replace(/^\[|\]$/g, '');
  if (isIP(literal) ? !isPublicAddress(literal) : !host.includes('.') || /\.(local|localhost|internal|intranet|lan|home|corp|arpa|test|invalid|example|onion)$/.test(host)) {
    throw new PageError('private', 'That address is not on the public internet.');
  }
  if (isOffLimits(host)) throw new PageError('blocked', `${host} needs an account or does not allow automated reading, so it is not opened.`);
  url.hash = '';
  return url;
}

/** DNS lookup that refuses to hand back an internal address. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, found) => {
    if (error) return callback(error, '', 0);
    const addresses = found as LookupAddress[];
    if (addresses.length === 0 || addresses.some((a) => !isPublicAddress(a.address))) {
      return callback(new PageError('private', 'That address is not on the public internet.'), '', 0);
    }
    if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

export interface FetchedFile { url: string; contentType: string; bytes: Buffer }
export interface FetchOptions { maxBytes?: number; timeoutMs?: number; signal?: AbortSignal; accept?: string }

interface RawResponse extends FetchedFile { status: number; location?: string }

/** Overridable so tests can use a local server; the address checks above still run. */
export const transport = { lookup: publicLookup };

function requestOnce(url: URL, { maxBytes = 6_000_000, timeoutMs = 20_000, signal, accept }: FetchOptions): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const deadline = AbortSignal.timeout(timeoutMs);
    const fail = (error: unknown) => {
      if (error instanceof PageError) reject(error);
      else if (deadline.aborted) reject(new PageError('timeout', `${url.hostname} did not answer in time.`));
      else if (signal?.aborted) reject(signal.reason);
      else reject(new PageError('failed', `${url.hostname} could not be reached.`));
    };
    const client = url.protocol === 'https:' ? https : http;
    const req = client.get(url, {
      lookup: transport.lookup,
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      headers: { 'User-Agent': RESEARCH_AGENT, Accept: accept ?? 'text/html,application/xhtml+xml,application/pdf,text/plain,application/json;q=0.9,image/*;q=0.8', 'Accept-Encoding': 'gzip, deflate, br', 'Accept-Language': 'en;q=0.9,*;q=0.5' },
    }, (res) => {
      const status = res.statusCode ?? 0;
      const base = { url: url.href, status, contentType: String(res.headers['content-type'] ?? '').toLowerCase() };
      if (status >= 300 && status < 400 && res.headers.location) {
        res.destroy();
        return resolve({ ...base, location: res.headers.location, bytes: Buffer.alloc(0) });
      }
      if (Number(res.headers['content-length'] ?? 0) > maxBytes) {
        res.destroy();
        return reject(new PageError('too-large', 'That file is too large to read here.'));
      }
      const encoding = String(res.headers['content-encoding'] ?? '').toLowerCase();
      const decoder = encoding === 'gzip' || encoding === 'x-gzip' ? createGunzip() : encoding === 'deflate' ? createInflate() : encoding === 'br' ? createBrotliDecompress() : null;
      const body: Readable = decoder ? res.pipe(decoder) : res;
      const chunks: Buffer[] = [];
      let size = 0;
      // Counted after decompression, so a small file cannot unpack into a huge one.
      body.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) {
          res.destroy();
          body.destroy();
          return reject(new PageError('too-large', 'That file is too large to read here.'));
        }
        chunks.push(chunk);
      });
      body.on('end', () => resolve({ ...base, bytes: Buffer.concat(chunks) }));
      body.on('error', fail);
      res.on('error', fail);
      res.on('aborted', () => fail(new Error('aborted')));
    });
    req.on('error', fail);
  });
}

async function follow(input: string | URL, options: FetchOptions, allow?: (url: URL) => Promise<void>): Promise<RawResponse> {
  let url = checkedUrl(input);
  for (let hop = 0; hop <= 5; hop++) {
    await allow?.(url);
    const response = await requestOnce(url, options);
    if (!response.location) return response;
    url = checkedUrl(new URL(response.location, url));
  }
  throw new PageError('failed', 'That page redirects too many times.');
}

interface Rule { allow: boolean; path: string }

/** The rules a robots.txt sets for us: our own group when it has one, otherwise the general one. */
export function parseRobots(text: string, name = ROBOTS_NAME): Rule[] {
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let open = false;
  for (const raw of text.split(/\r?\n/).slice(0, 5000)) {
    const [, key, value] = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(raw) ?? [];
    if (!key) continue;
    const field = key.toLowerCase();
    if (field === 'user-agent') {
      if (!open) groups.push({ agents: [], rules: [] });
      groups[groups.length - 1].agents.push(value.trim().toLowerCase());
      open = true;
    } else {
      open = false;
      if ((field === 'disallow' || field === 'allow') && groups.length && value.trim()) groups[groups.length - 1].rules.push({ allow: field === 'allow', path: value.trim() });
    }
  }
  const own = groups.filter((g) => g.agents.some((a) => a !== '*' && name.includes(a)));
  return (own.length ? own : groups.filter((g) => g.agents.includes('*'))).flatMap((g) => g.rules);
}

function ruleMatches(rule: string, path: string): boolean {
  const anchored = rule.endsWith('$');
  const parts = (anchored ? rule.slice(0, -1) : rule).split('*');
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  for (const part of parts.slice(1)) {
    const next = path.indexOf(part, at);
    if (next < 0) return false;
    at = next + part.length;
  }
  return !anchored || at === path.length || (parts.length > 1 && path.endsWith(parts[parts.length - 1]));
}

export function robotsAllow(rules: Rule[], path: string): boolean {
  let best: Rule | null = null;
  for (const rule of rules) {
    if (!ruleMatches(rule.path, path)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule;
  }
  return best?.allow ?? true;
}

const robots = new Map<string, { at: number; rules: Promise<Rule[]> }>();
const ROBOTS_TTL_MS = 60 * 60 * 1000;

async function respectRobots(url: URL, signal?: AbortSignal) {
  const cached = robots.get(url.origin);
  let entry = cached && Date.now() - cached.at < ROBOTS_TTL_MS ? cached : undefined;
  if (!entry) {
    if (robots.size > 500) robots.clear();
    entry = {
      at: Date.now(),
      rules: follow(`${url.origin}/robots.txt`, { maxBytes: 500_000, timeoutMs: 8_000, accept: 'text/plain' })
        .then((r) => (r.status === 200 && !r.contentType.includes('html') ? parseRobots(r.bytes.toString('utf8')) : r.status === 429 || r.status >= 500 ? [{ allow: false, path: '/' }] : []))
        .catch(() => []),
    };
    robots.set(url.origin, entry);
  }
  const rules = await entry.rules;
  signal?.throwIfAborted();
  if (!robotsAllow(rules, url.pathname + url.search)) throw new PageError('robots', `${url.hostname} asks automated readers not to open that page.`);
}

const busy = new Map<string, Promise<unknown>>();
/** One request at a time per site, a second apart, so research never leans on a small archive. */
function politely<T>(host: string, task: () => Promise<T>): Promise<T> {
  const before = busy.get(host) ?? Promise.resolve();
  const run = before.then(task, task);
  const settled = run.then(() => undefined, () => undefined).then(() => new Promise((resolve) => setTimeout(resolve, process.env.NODE_ENV === 'test' ? 0 : 800)));
  busy.set(host, settled);
  void settled.then(() => { if (busy.get(host) === settled) busy.delete(host); });
  return run;
}

const WALLS = /_Incapsula_Resource|cf-browser-verification|challenge-platform|Just a moment\.\.\.|captcha-delivery|px-captcha|Access Denied<\/title>|Please enable JavaScript and cookies/i;

/** Fetch one public page or file for research. */
export async function fetchPublic(input: string | URL, options: FetchOptions = {}): Promise<FetchedFile> {
  const url = checkedUrl(input);
  return politely(url.hostname, async () => {
    options.signal?.throwIfAborted();
    const response = await follow(url, options, (next) => respectRobots(next, options.signal));
    const host = new URL(response.url).hostname;
    if (response.status === 404 || response.status === 410) throw new PageError('missing', 'That page no longer exists.');
    if (response.status === 401 || response.status === 402 || response.status === 403 || response.status === 429 || response.status === 451) throw new PageError('refused', `${host} does not let this page be read automatically.`);
    if (response.status < 200 || response.status >= 300) throw new PageError('failed', `${host} answered with an error (${response.status}).`);
    if (response.contentType.includes('html') && response.bytes.length < 60_000 && WALLS.test(response.bytes.toString('latin1'))) throw new PageError('refused', `${host} blocks automated readers.`);
    return { url: response.url, contentType: response.contentType, bytes: response.bytes };
  });
}
