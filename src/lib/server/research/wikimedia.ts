import type { Biography, LicensedPhoto } from '@/lib/research/types';
import { createCache, HOUR } from './cache';
import { assertAllowedUrl, sourceFetch, sourceJson, SourceError, withParams } from './http';

const photos = createCache<LicensedPhoto | null>(3000, 24 * HOUR);
const bios = createCache<Biography | null>(3000, 24 * HOUR);

const FREE_LICENSE = /^(public domain|pd\b|cc0|cc[- ]by(?:[- ]sa)?\b|no restrictions|attribution\b)/i;
const NOT_FREE = /\b(nc|nd|fair use|non-?free)\b/i;

export const isFreeLicense = (license: string) => FREE_LICENSE.test(license.trim()) && !NOT_FREE.test(license);

const plain = (html: string | undefined): string =>
  (html ?? '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&[a-z]+;|&#\d+;/gi, ' ').replace(/\s+/g, ' ').trim();

interface ImageInfo {
  thumburl?: string;
  url: string;
  descriptionurl: string;
  thumbwidth?: number;
  thumbheight?: number;
  extmetadata?: Record<string, { value?: string } | undefined>;
}

/** Commons templates often carry a hidden copy of the text ("Unknown author Unknown author"). */
const once = (text: string) => /^(.+?)\s*\1$/.exec(text)?.[1] ?? text;

/** Portrait details for a Commons file, or null when its licence does not allow reuse. */
export async function commonsPhoto(file: string): Promise<LicensedPhoto | null> {
  const cached = photos.get(file);
  if (cached !== undefined) return cached;
  const result = await sourceJson<{ query?: { pages?: Record<string, { imageinfo?: ImageInfo[] }> } }>(
    withParams('https://commons.wikimedia.org/w/api.php', {
      action: 'query', titles: `File:${file}`, prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: 960, format: 'json',
    })
  );
  const info = Object.values(result.query?.pages ?? {})[0]?.imageinfo?.[0];
  const license = plain(info?.extmetadata?.LicenseShortName?.value);
  const photo: LicensedPhoto | null = info && isFreeLicense(license)
    ? {
        file,
        imageUrl: (info.thumburl ?? info.url).split('?')[0],
        pageUrl: info.descriptionurl,
        author: once(plain(info.extmetadata?.Artist?.value)).slice(0, 160) || 'Unknown author',
        license,
        licenseUrl: info.extmetadata?.LicenseUrl?.value,
        width: info.thumbwidth,
        height: info.thumbheight,
      }
    : null;
  photos.set(file, photo);
  return photo;
}

const IMAGE_HOSTS = new Set(['upload.wikimedia.org', 'thumb.wikimedia.org']);
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

/** Image bytes from Wikimedia's image hosts only, capped below the app's 10 MB photo limit. */
export async function fetchCommonsImage(input: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  const url = assertAllowedUrl(input);
  if (!IMAGE_HOSTS.has(url.hostname) || !url.pathname.startsWith('/wikipedia/commons/')) {
    throw new SourceError(url.hostname, 0, 'Only Wikimedia Commons images can be fetched');
  }
  const { bytes, contentType } = await sourceFetch(url, { headers: { Accept: 'image/*' }, maxBytes: 8_000_000, timeoutMs: 20_000 });
  const type = contentType.split(';')[0].trim().toLowerCase();
  if (!IMAGE_TYPES.has(type)) throw new SourceError(url.hostname, 415, 'Not a supported image');
  return { bytes, contentType: type };
}

const BIO_LIMIT = 1700;

export function trimBiography(text: string, limit = BIO_LIMIT): string {
  const clean = text.replace(/\s*\((?:listen|\/[^)]*\/)[^)]*\)/g, '').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n\n').trim();
  if (clean.length <= limit) return clean;
  const cut = clean.slice(0, limit);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'), cut.lastIndexOf('” '));
  return end > limit * 0.4 ? cut.slice(0, end + 1).trim() : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

/** The introduction of an English Wikipedia article, with its attribution. */
export async function wikipediaBiography(title: string): Promise<Biography | null> {
  const cached = bios.get(title);
  if (cached !== undefined) return cached;
  const result = await sourceJson<{ query?: { pages?: Record<string, { title: string; extract?: string }> } }>(
    withParams('https://en.wikipedia.org/w/api.php', {
      action: 'query', prop: 'extracts', exintro: 1, explaintext: 1, redirects: 1, titles: title, format: 'json',
    })
  );
  const page = Object.values(result.query?.pages ?? {})[0];
  const text = trimBiography(page?.extract ?? '');
  const bio = page && text.length > 60
    ? { title: page.title, text, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`, license: 'CC BY-SA 4.0' }
    : null;
  bios.set(title, bio);
  return bio;
}
