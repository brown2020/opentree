import { afterEach, describe, expect, it, vi } from 'vitest';
import { withinRateLimit } from './access';
import { beginSignIn, familySearchConfig, packToken, readPending, safeReturnTo, tokenFor } from './familysearch';
import { assertAllowedUrl, sourceFetch, SourceError } from './http';
import { fetchCommonsImage, isFreeLicense, trimBiography } from './wikimedia';

afterEach(() => vi.unstubAllGlobals());

describe('outbound requests', () => {
  it('reaches only the listed sources over HTTPS', () => {
    expect(assertAllowedUrl('https://www.wikidata.org/w/api.php').hostname).toBe('www.wikidata.org');
    for (const url of ['http://www.wikidata.org/', 'https://169.254.169.254/latest', 'https://localhost/', 'https://www.wikidata.org.evil.test/', 'https://user:pw@www.wikidata.org/', 'https://www.wikidata.org:8443/', 'file:///etc/passwd']) {
      expect(() => assertAllowedUrl(url)).toThrow(SourceError);
    }
  });
  it('does not follow redirects and stops oversized answers', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('x'.repeat(50)));
    vi.stubGlobal('fetch', fetchMock);
    await expect(sourceFetch('https://en.wikipedia.org/x', { maxBytes: 10 })).rejects.toMatchObject({ status: 413 });
    expect(fetchMock.mock.calls[0][1]?.redirect).toBe('error');
  });
  it('fetches images only from the Commons image host', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchCommonsImage('https://example.com/a.jpg')).rejects.toThrow();
    await expect(fetchCommonsImage('https://archive.org/a.jpg')).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('licences and text', () => {
  it('accepts free licences only', () => {
    for (const l of ['Public domain', 'CC0', 'CC BY 4.0', 'CC BY-SA 3.0']) expect(isFreeLicense(l)).toBe(true);
    for (const l of ['CC BY-NC 2.0', 'CC BY-ND 4.0', 'Fair use', '']) expect(isFreeLicense(l)).toBe(false);
  });
  it('shortens biographies at a sentence', () => {
    expect(trimBiography('One two three. Four five six. Seven eight nine.', 32)).toBe('One two three. Four five six.');
  });
});

describe('FamilySearch sign-in', () => {
  const config = familySearchConfig({ FAMILYSEARCH_CLIENT_ID: 'app' })!;
  it('is off until an app key is configured', () => expect(familySearchConfig({})).toBeNull());
  it('binds the answer to the browser and account that asked', () => {
    const { url, cookie } = beginSignIn(config, 'u1', 'https://app.test/cb', '/tree/abc');
    const state = new URL(url).searchParams.get('state');
    expect(new URL(url).searchParams.get('code_challenge_method')).toBe('S256');
    expect(readPending(cookie, state)).toMatchObject({ uid: 'u1', returnTo: '/tree/abc' });
    expect(readPending(cookie, 'other')).toBeNull();
    expect(readPending(undefined, state)).toBeNull();
    expect(tokenFor(packToken('u1', 'secret'), 'u1')).toBe('secret');
    expect(tokenFor(packToken('u1', 'secret'), 'u2')).toBeNull();
  });
  it('returns only to pages of this app', () => {
    for (const path of ['//evil.test', 'https://evil.test', '/tree/../x', undefined]) expect(safeReturnTo(path)).toBe('/');
  });
});

it('limits requests per user and minute', () => {
  for (let i = 0; i < 5; i++) expect(withinRateLimit('limit-test', 5, 1000)).toBe(true);
  expect(withinRateLimit('limit-test', 5, 1000)).toBe(false);
  expect(withinRateLimit('limit-test', 5, 62_000)).toBe(true);
});
