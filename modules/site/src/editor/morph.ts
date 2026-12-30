/**
 * Brings the live document of the preview frame to the document of a new render without reloading it: only what differs is
 * touched, every other node keeps its identity (and so its hover, focus, `<details>` and form state, an image its decode, the
 * frame its scroll). Pure DOM, no dependency; the new document is parsed by `DOMParser` (inert) and never inserted itself: nodes
 * that must be added are imported into the live document.
 */

import { stripUnsafe } from './previewSafe';

/** Our own nodes in the page (the cursor style of previewAttach.ts): never compared, never removed. */
const EDITOR_ATTR = 'data-qd-editor';
const BLOCK_ATTR = 'data-block-id';

export interface MorphResult {
  /** How many DOM changes were made (0: the page was already the new one). */
  changed: number;
  /** The documents cannot be morphed (no body): the caller sets the frame's `srcdoc` instead. */
  fallback: boolean;
}

type Mode = 'head' | 'body';
interface Ctx {
  live: Document;
  changed: number;
}

const isEditorNode = (n: Node): boolean => n.nodeType === 1 && (n as Element).hasAttribute(EDITOR_ATTR);

/** The identity of an element among its siblings: the block id, else the tag and its occurrence (head: the tag and attributes). */
function keysOf(parent: Node, mode: Mode): Map<Node, string> {
  const keys = new Map<Node, string>();
  const seen = new Map<string, number>();
  for (let n = parent.firstChild; n; n = n.nextSibling) {
    if (n.nodeType !== 1 || isEditorNode(n)) continue;
    const el = n as Element;
    const tag = el.localName;
    let base: string;
    if (mode === 'body') base = el.hasAttribute(BLOCK_ATTR) ? `k:${el.getAttribute(BLOCK_ATTR)}` : `t:${tag}`;
    else if (tag === 'style' || tag === 'title' || tag === 'script') base = `t:${tag}`;
    else base = `h:${tag}|${[...el.attributes].map(a => `${a.name}=${a.value}`).sort().join('|')}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    keys.set(n, `${base}#${count}`);
  }
  return keys;
}

/** Attributes the visitor changes by using the page (a `<details>` the person opened): kept as they are. */
const isUserState = (el: Element, name: string): boolean => name === 'open' && el.localName === 'details';

function syncAttributes(ctx: Ctx, live: Element, next: Element): void {
  for (const attr of [...live.attributes]) {
    if (attr.name === EDITOR_ATTR || isUserState(live, attr.name)) continue;
    if (!next.hasAttribute(attr.name)) {
      live.removeAttribute(attr.name);
      ctx.changed++;
    }
  }
  for (const attr of [...next.attributes]) {
    if (isUserState(live, attr.name)) continue;
    if (live.getAttribute(attr.name) !== attr.value) {
      live.setAttribute(attr.name, attr.value);
      ctx.changed++;
    }
  }
}

function morphElement(ctx: Ctx, live: Element, next: Element, mode: Mode): void {
  if (live.isEqualNode(next)) return;
  syncAttributes(ctx, live, next);
  morphChildren(ctx, live, next, mode);
}

function morphChildren(ctx: Ctx, liveParent: Node, nextParent: Node, mode: Mode): void {
  const liveKeys = keysOf(liveParent, mode);
  const nextKeys = keysOf(nextParent, mode);
  const byKey = new Map<string, Element>();
  for (const [node, key] of liveKeys) byKey.set(key, node as Element);
  const used = new Set<Node>();
  let cursor: Node | null = liveParent.firstChild;
  const advance = () => {
    while (cursor && (used.has(cursor) || isEditorNode(cursor))) cursor = cursor.nextSibling;
  };
  advance();

  for (let n = nextParent.firstChild; n; n = n.nextSibling) {
    if (isEditorNode(n)) continue;
    let target: Node | null = null;
    if (n.nodeType === 1) {
      const match = byKey.get(nextKeys.get(n)!);
      if (match && !used.has(match) && match.localName === (n as Element).localName) target = match;
    } else if (cursor && cursor.nodeType === n.nodeType) {
      target = cursor;
    }
    if (target) {
      if (target !== cursor) {
        liveParent.insertBefore(target, cursor);
        ctx.changed++;
      }
      used.add(target);
      if (n.nodeType === 1) morphElement(ctx, target as Element, n as Element, mode);
      else if (target.nodeValue !== n.nodeValue) {
        target.nodeValue = n.nodeValue;
        ctx.changed++;
      }
    } else {
      const added = ctx.live.importNode(n, true);
      liveParent.insertBefore(added, cursor);
      used.add(added);
      ctx.changed++;
    }
    advance();
  }

  for (let n = liveParent.firstChild; n; ) {
    const following: ChildNode | null = n.nextSibling;
    if (!used.has(n) && !isEditorNode(n)) {
      liveParent.removeChild(n);
      ctx.changed++;
    }
    n = following;
  }
}

/** Brings `live` (the frame's document) to `next` (a parsed render). `fallback` is true when that is not possible: nothing was changed then. */
export function morphDocument(live: Document, next: Document): MorphResult {
  if (!live.body || !next.body || !live.documentElement || !next.documentElement) return { changed: 0, fallback: true };
  // nothing that runs code or navigates is ever inserted into the live document, whatever the caller parsed
  stripUnsafe(next);
  for (const el of [next.documentElement, next.body]) for (const a of [...el.attributes]) if (a.name.toLowerCase().startsWith('on')) el.removeAttribute(a.name);
  const ctx: Ctx = { live, changed: 0 };
  syncAttributes(ctx, live.documentElement, next.documentElement);
  if (live.head && next.head) morphChildren(ctx, live.head, next.head, 'head');
  syncAttributes(ctx, live.body, next.body);
  morphChildren(ctx, live.body, next.body, 'body');
  return { changed: ctx.changed, fallback: false };
}

/**
 * Swaps one block of the live page for its new markup (`html` holds the block's element): the block is morphed in place.
 * Returns false when the block is not in the page or `html` has no such element (the caller renders the whole page then).
 */
export function swapBlock(live: Document, blockId: string, html: string, ownPartId?: string | null): boolean {
  const id = blockId.replace(/["\\]/g, '');
  // A block of a part (header, footer, shared) may have the id of a page block: the page's own block is the one that is not inside a part
  // (a `shared` block is itself the root of a part, but it is a block of the page)
  // (the part editor's own part is not foreign: its blocks are the ones being swapped)
  const foreign = (el: Element) => {
    const root = el.parentElement?.closest('[data-qs-part]');
    return !!root && !(ownPartId && root.getAttribute('data-qs-part') === ownPartId);
  };
  const current = [...live.querySelectorAll(`[${BLOCK_ATTR}="${id}"]`)].find(el => !foreign(el));
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  stripUnsafe(parsed.body);
  const next = parsed.querySelector(`[${BLOCK_ATTR}="${id}"]`);
  if (!current || !next || current.localName !== next.localName) return false;
  morphElement({ live, changed: 0 }, current, next, 'body');
  return true;
}
