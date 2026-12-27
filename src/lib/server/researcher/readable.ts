import { parse, type DefaultTreeAdapterTypes } from 'parse5';

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;

export interface PageLink { text: string; url: string }
export interface Readable { title: string; text: string; links: PageLink[]; images: PageLink[] }

const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'object', 'embed', 'canvas', 'form', 'select', 'button', 'input', 'textarea', 'dialog', 'nav', 'footer', 'audio', 'video']);
const BLOCK = new Set(['p', 'div', 'section', 'article', 'main', 'header', 'aside', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'dl', 'table', 'tr', 'blockquote', 'pre', 'figure', 'figcaption', 'hr', 'br', 'dt', 'dd', 'li', 'address', 'caption']);

const isElement = (node: Node): node is Element => 'tagName' in node;
const attr = (el: Element, name: string) => el.attrs.find((a) => a.name === name)?.value;

/** Text a person looking at the page could not see is a common way to smuggle instructions to an AI. */
function isHidden(el: Element): boolean {
  if (attr(el, 'hidden') !== undefined || attr(el, 'aria-hidden') === 'true') return true;
  const style = attr(el, 'style');
  return style ? /display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?![.\d]*[1-9])|font-size\s*:\s*0(?![.\d]*[1-9])|(left|top|text-indent)\s*:\s*-\d{3,}/i.test(style) : false;
}

/** Zero-width and direction-changing characters can hide text or make it read differently than it looks. */
export const cleanText = (text: string) => text.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u00ad]|\udb40[\udc00-\udfff]/g, '');

/** The visible words of an HTML page, plus its links. */
export function readHtml(html: string, baseUrl: string): Readable {
  const document = parse(html);
  let title = '';
  const out: string[] = [];
  const links = new Map<string, string>();
  const images = new Map<string, string>();
  const absolute = (href: string | undefined) => {
    if (!href || href.startsWith('#')) return null;
    try {
      const url = new URL(href, baseUrl);
      url.hash = '';
      return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
    } catch { return null; }
  };
  const textOf = (node: Node): string => ('value' in node ? node.value : 'childNodes' in node ? node.childNodes.map(textOf).join(' ') : '').replace(/\s+/g, ' ').trim();

  const visit = (node: Node, depth: number) => {
    if (depth > 400) return;
    if (node.nodeName === '#text') { out.push((node as DefaultTreeAdapterTypes.TextNode).value.replace(/\s+/g, ' ')); return; }
    if (isElement(node)) {
      const tag = node.tagName;
      if (tag === 'title' && !title) title = textOf(node);
      if (tag === 'head' || tag === 'title') { if (tag === 'head') node.childNodes.forEach((c) => isElement(c) && c.tagName === 'title' && visit(c, depth + 1)); return; }
      if (SKIP.has(tag) || isHidden(node)) return;
      if (tag === 'img') {
        const src = absolute(attr(node, 'src'));
        const alt = attr(node, 'alt')?.trim();
        if (src && Number(attr(node, 'width') ?? 999) >= 200) images.set(src, alt || 'image');
        if (alt) out.push(` [image: ${alt.slice(0, 200)}] `);
        return;
      }
      if (tag === 'a') {
        const url = absolute(attr(node, 'href'));
        const label = textOf(node).slice(0, 120);
        if (url && label && !links.has(url)) links.set(url, label);
      }
      const block = BLOCK.has(tag);
      if (block) out.push(tag === 'li' ? '\n- ' : '\n');
      node.childNodes.forEach((child) => visit(child, depth + 1));
      if (tag === 'td' || tag === 'th') out.push(' | ');
      else if (block) out.push('\n');
      return;
    }
    if ('childNodes' in node) node.childNodes.forEach((child) => visit(child, depth + 1));
  };
  visit(document, 0);
  const text = cleanText(out.join('')).replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const list = (map: Map<string, string>) => [...map].map(([url, label]) => ({ url, text: cleanText(label) }));
  return { title: cleanText(title).slice(0, 300), text, links: list(links), images: list(images) };
}

/** Decode a page using the character set it declares; old genealogy sites are often not UTF-8. */
export function decodePage(bytes: Buffer, contentType: string): string {
  const declared = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(bytes.subarray(0, 4096).toString('latin1'))?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(declared).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}
