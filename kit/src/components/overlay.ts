import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { EXTENSION_ID_ATTRIBUTE, EXTENSION_SCOPE, scopeIdFor } from '../extensionScope';

/**
 * The class that scopes an extension's styles (see `extensionScope`): its utility classes apply only inside elements
 * carrying this class and the extension's id, and never restyle the Console's own pages or another extension.
 * The Console puts both on every element it mounts an extension (or an Overview card) into.
 */
export { EXTENSION_SCOPE };

let overlayScope: string | null = null;
let overlayExtension: string | null = null;
let scopedOverlays: HTMLElement | null = null;

/**
 * The style scope of a mounted extension, given by the tree `defineExtension` mounts: the id the extension's CSS is
 * scoped to (`null`: the class alone). The kit can be shared (the Console's runtime gives one copy to every module),
 * so the scope is read from the React tree, not from a variable of the copy: two modules open at once, and the
 * Console's own pages, each get overlays in their own scope.
 */
export const OverlayScopeContext = createContext<{ id: string | null } | null>(null);

const scopedRoots = new Map<string, HTMLElement>();

function scopedRoot(id: string | null): HTMLElement {
  const key = id ?? '';
  let root = scopedRoots.get(key);
  if (!root?.isConnected) {
    root = document.createElement('div');
    root.className = EXTENSION_SCOPE;
    root.dataset.qdOverlays = '';
    if (id) root.setAttribute(EXTENSION_ID_ATTRIBUTE, id);
    document.body.appendChild(root);
    scopedRoots.set(key, root);
  }
  return root;
}

/**
 * Overlays (modals, menus, selects, tooltips) inside an extension go into a body-level element with the scope class
 * and the extension's id attribute, so the extension's styles reach them; elsewhere (the Console's own pages) into
 * `document.body`. Call it at the top of the component that portals (the scope comes from the React tree).
 */
export function useOverlayRoot(): HTMLElement {
  const scope = useContext(OverlayScopeContext);
  return scope ? scopedRoot(scope.id) : overlayRoot();
}

/**
 * Sets the scope of this copy of the kit for every overlay rendered outside an `OverlayScopeContext` (a module built
 * before the context, with its own copy of the kit, calls it through `defineExtension`). Kept for those modules;
 * `defineExtension` itself now uses the context.
 */
export function scopeOverlays(className: string | null, extensionId?: string | null): void {
  overlayScope = className;
  overlayExtension = extensionId ? scopeIdFor(extensionId) : null;
  if (scopedOverlays?.isConnected) markOverlays(scopedOverlays);
}

function markOverlays(element: HTMLElement): void {
  if (overlayExtension) element.setAttribute(EXTENSION_ID_ATTRIBUTE, overlayExtension);
  else element.removeAttribute(EXTENSION_ID_ATTRIBUTE);
}

/**
 * Where overlays are rendered without a scope in the React tree: `document.body`, or (after `scopeOverlays`) a
 * body-level element carrying the scope class and the extension's id. Components use `useOverlayRoot`, which reads the
 * tree's scope first.
 */
export function overlayRoot(): HTMLElement {
  if (!overlayScope) return document.body;
  if (!scopedOverlays?.isConnected) {
    scopedOverlays = document.createElement('div');
    scopedOverlays.className = overlayScope;
    scopedOverlays.dataset.qdOverlays = '';
    markOverlays(scopedOverlays);
    document.body.appendChild(scopedOverlays);
  }
  return scopedOverlays;
}

/** Space kept between a popover and its trigger, and the edges of the window. */
const GAP = 4;
const EDGE = 8;

export interface PopoverPosition {
  left: number;
  top: number;
  /** The trigger's width; the popover is at least as wide. */
  minWidth: number;
  /** Room on the chosen side, so a long list scrolls instead of leaving the window. */
  maxHeight: number;
  placement: 'bottom' | 'top';
}

/**
 * Where a popover goes: under its trigger, or above it when there is not enough room below and more above; aligned to
 * the trigger's start (or end) and kept inside the window. Measured before paint and again on scroll and resize.
 */
export function usePopoverPosition(
  open: boolean,
  trigger: HTMLElement | null,
  panel: RefObject<HTMLElement | null>,
  align: 'start' | 'end' = 'start',
): PopoverPosition | null {
  const [position, setPosition] = useState<PopoverPosition | null>(null);

  const place = useCallback(() => {
    if (!trigger || !panel.current) return;
    const t = trigger.getBoundingClientRect();
    const p = panel.current.getBoundingClientRect();
    const below = window.innerHeight - t.bottom - GAP - EDGE;
    const above = t.top - GAP - EDGE;
    const placement = p.height > below && above > below ? 'top' : 'bottom';
    const maxHeight = Math.max(120, placement === 'bottom' ? below : above);
    const height = Math.min(p.height, maxHeight);
    // A panel placed near the right edge is squeezed to the room left of it: its content width says how wide it wants to be
    const width = Math.max(p.width, panel.current.scrollWidth, t.width);
    const wanted = align === 'end' ? t.right - width : t.left;
    const left = Math.min(Math.max(EDGE, wanted), Math.max(EDGE, window.innerWidth - width - EDGE));
    const top = placement === 'bottom' ? t.bottom + GAP : t.top - GAP - height;
    setPosition(prev =>
      prev && prev.left === left && prev.top === top && prev.minWidth === t.width && prev.maxHeight === maxHeight && prev.placement === placement
        ? prev
        : { left, top, minWidth: t.width, maxHeight, placement },
    );
  }, [trigger, panel, align]);

  useLayoutEffect(() => {
    if (!open) return;
    // Measuring needs the rendered panel, so the position is set from this effect
    // eslint-disable-next-line react-hooks/set-state-in-effect
    place();
    window.addEventListener('resize', place);
    const observer = typeof ResizeObserver === 'function' && panel.current ? new ResizeObserver(place) : null;
    if (observer && panel.current) observer.observe(panel.current);
    return () => {
      window.removeEventListener('resize', place);
      observer?.disconnect();
    };
  }, [open, place, panel]);

  return open ? position : null;
}

/**
 * Closes a popover on a press outside its trigger and panel, and (when `onScroll` is given) when the page scrolls
 * under it; a scroll inside the panel itself is its own list scrolling and is ignored.
 */
export function useDismiss(
  open: boolean,
  inside: () => (Element | null)[],
  onOutside: () => void,
  onScroll?: () => void,
) {
  const insideRef = useRef(inside);
  const outsideRef = useRef(onOutside);
  const scrollRef = useRef(onScroll);
  useEffect(() => {
    insideRef.current = inside;
    outsideRef.current = onOutside;
    scrollRef.current = onScroll;
  });
  useEffect(() => {
    if (!open) return;
    const contains = (target: EventTarget | null) =>
      target instanceof Node && insideRef.current().some(el => el?.contains(target));
    const onPointer = (e: PointerEvent | MouseEvent) => { if (!contains(e.target)) outsideRef.current(); };
    const onPageScroll = (e: Event) => { if (!contains(e.target)) scrollRef.current?.(); };
    document.addEventListener('pointerdown', onPointer, true);
    // jsdom (tests) and older browsers send mousedown without pointerdown
    document.addEventListener('mousedown', onPointer, true);
    window.addEventListener('scroll', onPageScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('mousedown', onPointer, true);
      window.removeEventListener('scroll', onPageScroll, true);
    };
  }, [open]);
}

let locks = 0;
let savedOverflow = '';

/** Stops the page behind an open dialog from scrolling; nested dialogs share one lock. */
export function useBodyScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    if (locks++ === 0) {
      savedOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    return () => {
      if (--locks === 0) document.body.style.overflow = savedOverflow;
    };
  }, [active]);
}

/** Index of the next enabled item from `from` in direction `step` (wrapping off); `from` itself when none. */
export function nextEnabled(disabled: readonly boolean[], from: number, step: 1 | -1): number {
  for (let i = from + step; i >= 0 && i < disabled.length; i += step) if (!disabled[i]) return i;
  return from;
}

export function firstEnabled(disabled: readonly boolean[]): number {
  return disabled.findIndex(d => !d);
}

export function lastEnabled(disabled: readonly boolean[]): number {
  for (let i = disabled.length - 1; i >= 0; i--) if (!disabled[i]) return i;
  return -1;
}

/**
 * Type-ahead: the typed letters (kept for half a second) jump to the next enabled item whose label starts with them,
 * after the current one; repeating one letter cycles through the items starting with it.
 */
export function useTypeahead() {
  const buffer = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return useCallback((key: string, labels: readonly string[], disabled: readonly boolean[], current: number): number => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { buffer.current = ''; }, 500);
    buffer.current += key.toLowerCase();
    const query = buffer.current;
    const repeated = query.length > 1 && [...query].every(c => c === query[0]);
    const search = repeated ? query[0] : query;
    const start = query.length === 1 || repeated ? current + 1 : current;
    for (let n = 0; n < labels.length; n++) {
      const i = (Math.max(0, start) + n) % labels.length;
      if (!disabled[i] && labels[i].toLowerCase().startsWith(search)) return i;
    }
    return current;
  }, []);
}

/** A printable key without modifiers (type-ahead), not Space. */
export function isTypeaheadKey(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): boolean {
  return e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey;
}
