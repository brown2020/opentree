/** A path in this app to go back to after paying. Anything else, such as another site's address, becomes the home page. */
export function safeReturnPath(path: string | null | undefined): string {
  if (!path || !/^\/(?![/\\])/.test(path) || /[\\\u0000-\u001f]/.test(path)) return '/';
  const url = new URL(path, 'https://opentree.invalid');
  if (url.host !== 'opentree.invalid' || /^\/(credits\/(success|checkout)|login|signup|api)(\/|$)/.test(url.pathname)) return '/';
  return `${url.pathname}${url.search}${url.hash}`;
}
