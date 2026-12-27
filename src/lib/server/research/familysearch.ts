import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { parseFamilySearchAncestry, parseFamilySearchSearch, type FamilySearchFeed, type FamilySearchPerson } from '@/lib/research/familysearchParse';
import type { ExternalPerson } from '@/lib/research/types';
import { sourceJson, withParams } from './http';
import type { PersonQuery } from './wikidata';

/**
 * Read-only FamilySearch Family Tree access. FamilySearch issues an app key
 * after a compatibility review; until FAMILYSEARCH_CLIENT_ID is set the source
 * reports that setup is needed and nothing is requested.
 */
export interface FamilySearchConfig {
  clientId: string;
  identHost: string;
  apiHost: string;
  redirectUri?: string;
}

export function familySearchConfig(env: Record<string, string | undefined> = process.env): FamilySearchConfig | null {
  const clientId = env.FAMILYSEARCH_CLIENT_ID?.trim();
  if (!clientId) return null;
  const beta = env.FAMILYSEARCH_ENV === 'beta';
  return {
    clientId,
    identHost: beta ? 'identbeta.familysearch.org' : 'ident.familysearch.org',
    apiHost: beta ? 'apibeta.familysearch.org' : 'api.familysearch.org',
    redirectUri: env.FAMILYSEARCH_REDIRECT_URI?.trim() || undefined,
  };
}

export const FS_TOKEN_COOKIE = 'ot-fs';
export const FS_STATE_COOKIE = 'ot-fs-state';
/** Tokens last at most 24 hours, or 60 minutes unused. */
export const FS_TOKEN_MAX_AGE = 24 * 60 * 60;

export interface PendingSignIn { uid: string; state: string; verifier: string; returnTo: string }

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
function decode<T>(value: string | undefined): T | null {
  try {
    return value ? (JSON.parse(Buffer.from(value, 'base64url').toString()) as T) : null;
  } catch {
    return null;
  }
}

/** Only in-app tree pages may be returned to after signing in. */
export const safeReturnTo = (path: string | undefined) => (path && /^\/tree\/[\w-]{1,80}(\?[\w=&-]{0,100})?$/.test(path) ? path : '/');

export function beginSignIn(config: FamilySearchConfig, uid: string, redirectUri: string, returnTo: string | undefined) {
  const state = randomBytes(24).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const pending: PendingSignIn = { uid, state, verifier, returnTo: safeReturnTo(returnTo) };
  const url = withParams(`https://${config.identHost}/cis-web/oauth2/v3/authorization`, {
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: redirectUri,
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  });
  return { url: url.toString(), cookie: encode(pending) };
}

export function readPending(cookie: string | undefined, state: string | null): PendingSignIn | null {
  const pending = decode<PendingSignIn>(cookie);
  if (!pending?.state || !pending.uid || !state) return null;
  const a = Buffer.from(pending.state);
  const b = Buffer.from(state);
  return a.length === b.length && timingSafeEqual(a, b) ? { ...pending, returnTo: safeReturnTo(pending.returnTo) } : null;
}

export async function exchangeCode(config: FamilySearchConfig, code: string, verifier: string, redirectUri: string): Promise<string> {
  const token = await sourceJson<{ access_token?: string }>(`https://${config.identHost}/cis-web/oauth2/v3/token`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: config.clientId, redirect_uri: redirectUri, code_verifier: verifier }),
    retries: 0,
  });
  if (!token.access_token) throw new Error('FamilySearch returned no access token');
  return token.access_token;
}

/** The token cookie names the OpenTree user it belongs to, so a shared browser never crosses accounts. */
export const packToken = (uid: string, token: string) => encode({ uid, token });
export function tokenFor(cookie: string | undefined, uid: string): string | null {
  const value = decode<{ uid: string; token: string }>(cookie);
  return value && value.uid === uid && typeof value.token === 'string' ? value.token : null;
}

const GENERATIONS = 8;

/** A person and up to eight generations of ancestors. */
export async function familySearchAncestry(config: FamilySearchConfig, token: string, personId: string): Promise<ExternalPerson[]> {
  if (!/^[A-Z0-9-]{4,12}$/i.test(personId)) return [];
  const result = await sourceJson<{ persons?: FamilySearchPerson[] }>(
    withParams(`https://${config.apiHost}/platform/tree/ancestry`, { person: personId, generations: GENERATIONS, personDetails: 'true' }),
    { headers: { Authorization: `Bearer ${token}`, Accept: 'application/x-fs-v1+json' }, timeoutMs: 30_000 }
  );
  return parseFamilySearchAncestry(result.persons ?? [], GENERATIONS);
}

export async function searchFamilySearch(config: FamilySearchConfig, token: string, q: PersonQuery): Promise<ExternalPerson[]> {
  const feed = await sourceJson<FamilySearchFeed>(
    withParams(`https://${config.apiHost}/platform/tree/search`, {
      'q.givenName': q.given,
      'q.surname': q.surname,
      'q.birthLikeDate.from': q.birthYear ? q.birthYear - 2 : undefined,
      'q.birthLikeDate.to': q.birthYear ? q.birthYear + 2 : undefined,
      'q.deathLikeDate.from': q.deathYear ? q.deathYear - 2 : undefined,
      'q.deathLikeDate.to': q.deathYear ? q.deathYear + 2 : undefined,
      count: 10,
    }),
    { headers: { Authorization: `Bearer ${token}`, Accept: 'application/x-gedcomx-atom+json' } }
  );
  return parseFamilySearchSearch(feed);
}
