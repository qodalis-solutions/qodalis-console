import { allowedSandbox } from './editor/previewSafe';
/**
 * The server's preview page (`POST /sites/{id}/preview`) as the `srcdoc` of a frame: its `csp` goes in a `<meta>` first in `<head>` unless the page already carries one
 * (then nothing is added: two policies would only narrow each other, and the server's own is the one to trust). The page is otherwise left exactly as the server sent it.
 */
export function themePreviewDocument(html: string, csp: string): string {
  if (!csp || /<meta[^>]+http-equiv\s*=\s*["']?content-security-policy/i.test(html)) return html;
  const meta = `<meta http-equiv="Content-Security-Policy" content="${csp.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">`;
  if (/<head(?:\s[^>]*)?>/i.test(html)) return html.replace(/<head(?:\s[^>]*)?>/i, m => `${m}${meta}`);
  if (/<html(?:\s[^>]*)?>/i.test(html)) return html.replace(/<html(?:\s[^>]*)?>/i, m => `${m}<head>${meta}</head>`);
  return `<!DOCTYPE html><html><head>${meta}</head><body>${html}</body></html>`;
}

/** The frame's sandbox: the server's tokens that are on the allow-list (`allow-scripts allow-forms allow-popups`); `allow-same-origin` and anything else is dropped (a theme script would run on the Console's origin or take the window away). */
export function themeSandbox(sandbox: string): string {
  return allowedSandbox(sandbox);
}
