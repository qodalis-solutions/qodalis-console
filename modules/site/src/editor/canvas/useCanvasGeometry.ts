import { useCallback, useEffect, useMemo, useReducer, type RefObject } from 'react';
import { collectRects, type Point, type Rect } from './geometry';

export interface CanvasGeometry {
  /** The frame's document (null until it loaded). */
  doc: Document | null;
  scale: number;
  /** The frame's area inside the canvas wrapper, in pixels of the parent (what the overlay layer covers). */
  viewport: Rect | null;
  /** Every block's rectangle in layer coordinates: the frame's own viewport times `scale`, from the frame's top left corner. */
  rects: Map<string, Rect>;
  /** The same, read from the document now (a drag must not use a render's old numbers). */
  collect: () => Map<string, Rect>;
  /** A point of the parent window (a pointer event's `clientX`/`clientY`) in layer coordinates. */
  fromClient: (x: number, y: number) => Point;
  /** A point of the frame document (an event inside it) in layer coordinates. */
  fromFrame: (x: number, y: number) => Point;
  /** A layer point in the parent window's client coordinates. */
  toClient: (p: Point) => Point;
  /** Measure again (the frame loaded, something was rendered). */
  refresh: () => void;
  /** Changes with every measurement. */
  tick: number;
}

interface Options {
  frame: RefObject<HTMLIFrameElement | null>;
  /** The element the overlay is positioned in (the frame's viewport is measured relative to it). */
  wrapper: RefObject<HTMLElement | null>;
  doc: Document | null;
  /** The frame is shown scaled by this factor (CSS transform: the zoom); every rectangle is multiplied by it. */
  scale?: number;
  /** Anything that changes what the page looks like (the rendered html, the device): measured again after a render. */
  renderKey?: unknown;
}

const empty = new Map<string, Rect>();

/**
 * The positions of the blocks of the preview frame in the parent window. The numbers are re-measured when the frame scrolls or
 * resizes (a ResizeObserver on the frame, the element around it, and the page's root and body), while the device wrapper's width
 * transition runs and ends, on a device or zoom change, when images inside it load, when its document is
 * replaced and after every render of the preview; nothing is put in the page.
 */
export function useCanvasGeometry({ frame, wrapper, doc, scale = 1, renderKey }: Options): CanvasGeometry {
  const [tick, refresh] = useReducer((n: number) => n + 1, 0);

  // Read from the DOM when called (never during a render that must stay pure: only from effects, handlers and the memos below)
  const clientRect = (): Rect | null => {
    const el = frame.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  };
  const viewportNow = (): Rect | null => {
    const r = clientRect();
    const w = wrapper.current?.getBoundingClientRect();
    return r && { ...r, left: r.left - (w?.left ?? 0), top: r.top - (w?.top ?? 0) };
  };
  const collect = useCallback(() => (doc ? collectRects(doc, scale) : empty), [doc, scale]);

  useEffect(() => {
    if (!doc) return;
    const win = doc.defaultView;
    let raf = 0;
    const later = () => {
      if (typeof requestAnimationFrame !== 'function') return refresh();
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        refresh();
      });
    };
    win?.addEventListener('scroll', later);
    win?.addEventListener('resize', later);
    doc.addEventListener('load', later, true);
    window.addEventListener('resize', later);
    // the scroll area around the frame scrolls (a zoomed page wider than the stage): `scroll` does not bubble, so it is caught on the way down
    const holder = wrapper.current;
    holder?.addEventListener('scroll', later, true);
    // the device wrapper animates its width: the page inside reflows and the frame moves while it runs, and again when it ends
    holder?.addEventListener('transitionrun', later, true);
    holder?.addEventListener('transitionend', later, true);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(later);
      const el = frame.current;
      if (el) observer.observe(el);
      // the element that clips and scales the frame (its width is what changes with a device)
      if (el?.parentElement) observer.observe(el.parentElement);
      if (doc.documentElement) observer.observe(doc.documentElement);
      if (doc.body) observer.observe(doc.body);
    }
    refresh();
    return () => {
      win?.removeEventListener('scroll', later);
      win?.removeEventListener('resize', later);
      doc.removeEventListener('load', later, true);
      window.removeEventListener('resize', later);
      holder?.removeEventListener('scroll', later, true);
      holder?.removeEventListener('transitionrun', later, true);
      holder?.removeEventListener('transitionend', later, true);
      observer?.disconnect();
      if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
    };
  }, [doc, frame, wrapper]);

  // A device or zoom change moves the frame after this render (its width animates): measure again once the layout has settled
  useEffect(() => {
    if (!doc) return;
    if (typeof requestAnimationFrame !== 'function') return refresh();
    const raf = requestAnimationFrame(() => refresh());
    return () => {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
    };
  }, [doc, scale, renderKey]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rects = useMemo(() => collect(), [collect, tick, renderKey]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const viewport = useMemo(() => viewportNow(), [tick, renderKey, doc]);

  const fromClient = (x: number, y: number): Point => {
    const v = clientRect();
    return { x: x - (v?.left ?? 0), y: y - (v?.top ?? 0) };
  };
  const fromFrame = (x: number, y: number): Point => ({ x: x * scale, y: y * scale });
  const toClient = (p: Point): Point => {
    const v = clientRect();
    return { x: p.x + (v?.left ?? 0), y: p.y + (v?.top ?? 0) };
  };

  return { doc, scale, viewport, rects, collect, fromClient, fromFrame, toClient, refresh, tick };
}
