/**
 * The builder canvas runs no script: its frame is `sandbox="allow-same-origin"` (the Console reaches into it to edit), so anything that could run
 * code in that origin is kept out of what the frame shows, three ways: a Content-Security-Policy first in `<head>` (no script, object, base or
 * form target), the markup stripped of `<script>`, `on*` attributes, `javascript:` addresses, `<base>`, a refresh `<meta>`, `<object>`,
 * `<embed>` and `<iframe>` (here, and again on everything that is morphed into the live document), and the frame's sandbox without `allow-scripts`.
 */

/** The policy of the canvas frame: no script at all, no plugin, no base, no form sent. */
export const CANVAS_CSP = "script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

const REMOVED = 'script, base, object, embed, iframe, frame, frameset, applet, meta[http-equiv="refresh" i]';
const URL_ATTRS = ['href', 'src', 'action', 'formaction', 'xlink:href', 'data', 'poster', 'srcset'];
/** A web address that runs code (`javascript:`, also with spaces, control characters or an entity-decoded scheme in front). */
const SCRIPT_URL = /^[\s\p{Cc}]*(?:j[\s\p{Cc}]*a[\s\p{Cc}]*v[\s\p{Cc}]*a[\s\p{Cc}]*s[\s\p{Cc}]*c[\s\p{Cc}]*r[\s\p{Cc}]*i[\s\p{Cc}]*p[\s\p{Cc}]*t|vbscript)[\s\p{Cc}]*:/iu;

/** Removes from `root` (an element or document, in place) what could run code or navigate the frame or the Console. */
export function stripUnsafe(root: ParentNode): void {
  root.querySelectorAll(REMOVED).forEach(el => el.remove());
  root.querySelectorAll('*').forEach(el => {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) el.removeAttribute(attr.name);
      else if (URL_ATTRS.includes(name) && SCRIPT_URL.test(attr.value)) el.removeAttribute(attr.name);
      else if (name === 'target' && /^_(top|parent)$/i.test(attr.value.trim())) el.removeAttribute(attr.name);
      else if (name === 'ping' || name === 'formaction') el.removeAttribute(attr.name);
    }
  });
  // A `<template>` keeps its content in a fragment the queries above do not enter, and a declarative shadow root (`shadowrootmode`) turns that content into live DOM when the frame parses it
  root.querySelectorAll('template').forEach(template => stripUnsafe(template.content));
}

/** The only sandbox tokens a preview frame may carry, whatever the server sends: never same-origin, top navigation, modals or popups that escape the sandbox. */
export const SANDBOX_TOKENS = ['allow-scripts', 'allow-forms', 'allow-popups'];

/** The tokens of a server's sandbox that are on the allow-list, each once. */
export function allowedSandbox(sandbox: string): string {
  return [...new Set(sandbox.split(/\s+/).filter(t => SANDBOX_TOKENS.includes(t)))].join(' ');
}

const meta = (policy: string) => `<meta http-equiv="Content-Security-Policy" content="${policy.replace(/"/g, '&quot;')}">`;

/** `html` (a whole page) as the canvas frame shows it: stripped of unsafe markup, our policy (and the engine's, when it gave one) as the first elements of `<head>`. */
export function canvasDocument(html: string, enginePolicy?: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  stripUnsafe(doc);
  for (const old of doc.head.querySelectorAll('meta[http-equiv="Content-Security-Policy" i]')) old.remove();
  const policies = [CANVAS_CSP, ...(enginePolicy ? [enginePolicy] : [])];
  doc.head.insertAdjacentHTML('afterbegin', policies.map(meta).join(''));
  return `<!DOCTYPE html>${doc.documentElement.outerHTML}`;
}

/** A block's markup, stripped (what the canvas swaps in for one block). */
export function canvasBlock(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  stripUnsafe(doc.body);
  return doc.body.innerHTML;
}

/** The sandbox of a frame that runs a page's scripts: the engine's tokens that are on the allow-list, else `allow-scripts`. */
export function scriptsSandbox(engine?: string): string {
  return allowedSandbox(engine ?? '') || 'allow-scripts';
}
