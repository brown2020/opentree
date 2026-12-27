import type { OpenedPage } from '@/lib/researcher/types';
import { cleanText, decodePage, readHtml } from './readable';
import { fetchPublic, PageError } from './safeFetch';

const IMAGE = /^image\/(jpeg|png|webp|gif)/;
const MAX_SCAN = 18_000_000;

const archiveItem = (url: URL) => (/(^|\.)archive\.org$/.test(url.hostname) ? /^\/(?:details|stream)\/([\w.-]+)/.exec(url.pathname)?.[1] : undefined);

/** Digitized books on the Internet Archive: read the book's own text instead of the page around it. */
async function openArchiveBook(id: string, signal?: AbortSignal): Promise<OpenedPage | null> {
  const meta = JSON.parse((await fetchPublic(`https://archive.org/metadata/${id}`, { signal, maxBytes: 8_000_000, accept: 'application/json' })).bytes.toString('utf8')) as {
    metadata?: Record<string, string | string[]>; files?: { name: string; size?: string; format?: string }[];
  };
  const info = meta.metadata;
  if (!info) throw new PageError('missing', 'The Internet Archive has no such item.');
  if (info['access-restricted-item'] === 'true') throw new PageError('refused', 'This book can only be borrowed with an account, so it is not opened.');
  const file = meta.files?.find((f) => f.name.endsWith('_djvu.txt')) ?? meta.files?.find((f) => f.name.endsWith('.txt') && !/meta|_files/.test(f.name));
  if (!file) return null;
  const text = await fetchPublic(`https://archive.org/download/${id}/${encodeURIComponent(file.name)}`, { signal, maxBytes: 20_000_000, timeoutMs: 45_000 });
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
  return {
    url: `https://archive.org/details/${id}`,
    title: [first(info.title) || id, first(info.creator), first(info.date).slice(0, 10)].filter(Boolean).join(', ').slice(0, 300),
    text: cleanText(text.bytes.toString('utf8')).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n'), links: [], images: [],
  };
}

export async function readPdf(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  // PDF.js takes over the memory it is given.
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  try {
    const { text } = await extractText(pdf, { mergePages: true });
    return cleanText(text);
  } finally {
    await pdf.loadingTask.destroy();
  }
}

const fileName = (url: string) => decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? new URL(url).hostname).slice(0, 200);

export async function openPage(address: string, signal?: AbortSignal): Promise<OpenedPage> {
  let item: string | undefined;
  try { item = archiveItem(new URL(address)); } catch { /* reported by fetchPublic */ }
  if (item) {
    const book = await openArchiveBook(item, signal);
    if (book) return book;
  }
  const file = await fetchPublic(address, { signal, maxBytes: MAX_SCAN, timeoutMs: 30_000 });
  const base = { url: file.url, links: [], images: [] };
  if (IMAGE.test(file.contentType)) return { ...base, title: fileName(file.url), text: '', scan: { bytes: file.bytes, mediaType: file.contentType.split(';')[0] } };
  if (file.contentType.includes('pdf') || file.bytes.subarray(0, 5).toString('latin1') === '%PDF-') {
    const text = await readPdf(file.bytes).catch(() => '');
    // Scanned books have pictures of pages and no words.
    return text.replace(/\s/g, '').length > 200 ? { ...base, title: fileName(file.url), text } : { ...base, title: fileName(file.url), text: '', scan: { bytes: file.bytes, mediaType: 'application/pdf' } };
  }
  const body = decodePage(file.bytes, file.contentType);
  if (file.contentType.includes('html') || /^\s*(<!doctype html|<html)/i.test(body)) return { url: file.url, ...readHtml(body, file.url) };
  if (/^text\/|json|xml/.test(file.contentType)) return { ...base, title: fileName(file.url), text: cleanText(body) };
  throw new PageError('type', 'That is not a page, a PDF, or a picture.');
}
