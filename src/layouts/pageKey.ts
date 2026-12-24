/**
 * What identifies the page on screen: its path, but for a plugin's page (`/x/<id>/...`) only `/x/<id>`, whose own
 * routing below it (a trailing slash, a sub-path, a cleaned query) is the page's business: the page is not mounted
 * again by it. A shown error is still cleared by any navigation (`resetKeys`).
 */
export function pageKey(pathname: string): string {
  const extension = /^\/x\/[^/]+/.exec(pathname);
  if (extension) return extension[0];
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}
