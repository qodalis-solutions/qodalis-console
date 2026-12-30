import { useCallback, useEffect, useRef, useState } from 'react';
import type { Catalog, PageDocument } from '@qodalis/site-engine';
import { canDrop } from '../model';
import { insertionAt, movedPast, type Insertion, type Point, type Rect } from './geometry';
import type { CanvasGeometry } from './useCanvasGeometry';

export type DragSource = { kind: 'move'; id: string } | { kind: 'new'; type: string };

export interface DragState {
  source: DragSource;
  /** The pointer in layer coordinates. */
  point: Point;
  /** Where the block would go (null: nowhere under the pointer). */
  insertion: Insertion | null;
  /** The pointer is over the page (a release outside it cancels). */
  inside: boolean;
}

export interface DragEnv {
  geo: CanvasGeometry;
  doc: PageDocument;
  catalog: Catalog;
  pageKind: 'page' | 'item';
  containers: ReadonlySet<string>;
  /** The page's area in layer coordinates (where an empty page takes a block). */
  rootRect: Rect | null;
  /** The block is dropped: `insertion` is valid. */
  onDrop: (source: DragSource, insertion: Insertion) => void;
}

/** How close to the top or bottom edge of the frame the pointer scrolls it, and how fast (pixels per tick, at the very edge). */
export const EDGE_PX = 40;
export const SCROLL_MAX = 18;
const TICK_MS = 16;

/** The scroll step for a pointer at `y` in a viewport of `height`: negative near the top, positive near the bottom, 0 elsewhere. */
export function scrollStep(y: number, height: number): number {
  if (height <= 0) return 0;
  if (y < EDGE_PX) return -Math.ceil(SCROLL_MAX * Math.min(1, (EDGE_PX - y) / EDGE_PX));
  if (y > height - EDGE_PX) return Math.ceil(SCROLL_MAX * Math.min(1, (y - (height - EDGE_PX)) / EDGE_PX));
  return 0;
}

/**
 * Dragging on the canvas with pointer events. `press` starts a drag that becomes real after 4 px of movement (so a plain click still
 * selects); `start` begins at once (a block of the library). While it runs the pointer is followed on the parent window and on the
 * frame document, the nearest valid slot is computed on every move, the frame scrolls near its top and bottom edges, Escape cancels
 * and a release over the page drops.
 */
export function useCanvasDrag(env: DragEnv) {
  const live = useRef(env);
  useEffect(() => {
    live.current = env;
  });
  const run = useRef<{ source: DragSource; origin: Point; active: boolean; last: Point } | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stepRef = useRef(0);
  const justDragged = useRef(false);
  const [drag, setDrag] = useState<DragState | null>(null);

  const insertionFor = useCallback((source: DragSource, point: Point): Insertion | null => {
    const { geo, doc, catalog, pageKind, containers, rootRect } = live.current;
    const accept = (parentId: string | null) => {
      if (source.kind === 'move') return canDrop(doc, catalog, { moveId: source.id }, parentId);
      if (pageKind !== 'item' && catalog.blocks.find(b => b.type === source.type)?.itemPageOnly) return false;
      return canDrop(doc, catalog, { type: source.type }, parentId);
    };
    return insertionAt(doc, geo.collect(), containers, point.x, point.y, accept, rootRect);
  }, []);

  const isInside = (point: Point) => {
    const v = live.current.geo.viewport;
    return !v || (point.x >= 0 && point.y >= 0 && point.x <= v.width && point.y <= v.height);
  };

  const stopScroll = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    stepRef.current = 0;
  };

  const show = useCallback((point: Point) => {
    const r = run.current;
    if (!r?.active) return;
    r.last = point;
    setDrag({ source: r.source, point, insertion: insertionFor(r.source, point), inside: isInside(point) });
  }, [insertionFor]);

  const end = useCallback((drop: boolean) => {
    const r = run.current;
    run.current = null;
    cleanup.current?.();
    cleanup.current = null;
    stopScroll();
    if (r?.active) {
      justDragged.current = true;
      setTimeout(() => {
        justDragged.current = false;
      }, 0);
      const insertion = drop && isInside(r.last) ? insertionFor(r.source, r.last) : null;
      setDrag(null);
      if (insertion?.valid) live.current.onDrop(r.source, insertion);
    }
  }, [insertionFor]);

  const follow = useCallback((point: Point) => {
    const r = run.current;
    if (!r) return;
    if (!r.active) {
      if (!movedPast(point.x - r.origin.x, point.y - r.origin.y)) return;
      r.active = true;
    }
    show(point);
    const v = live.current.geo.viewport;
    stepRef.current = v ? scrollStep(point.y, v.height) : 0;
    if (stepRef.current !== 0 && !timer.current) {
      timer.current = setInterval(() => {
        const win = live.current.geo.doc?.defaultView;
        if (!stepRef.current || !win || !run.current) return stopScroll();
        win.scrollBy?.(0, stepRef.current / live.current.geo.scale);
        live.current.geo.refresh();
        show(run.current.last);
      }, TICK_MS);
    } else if (stepRef.current === 0) stopScroll();
  }, [show]);

  const begin = useCallback((source: DragSource, origin: Point, active: boolean) => {
    cleanup.current?.();
    run.current = { source, origin, active, last: origin };
    const { geo } = live.current;
    const win = window;
    const frameDoc = geo.doc;
    const onParentMove = (e: Event) => follow(live.current.geo.fromClient((e as MouseEvent).clientX, (e as MouseEvent).clientY));
    const onFrameMove = (e: Event) => follow(live.current.geo.fromFrame((e as MouseEvent).clientX, (e as MouseEvent).clientY));
    // the release counts as a last move (a fast release may come without a move event before it)
    const onParentUp = (e: Event) => {
      follow(live.current.geo.fromClient((e as MouseEvent).clientX, (e as MouseEvent).clientY));
      end(true);
    };
    const onFrameUp = (e: Event) => {
      follow(live.current.geo.fromFrame((e as MouseEvent).clientX, (e as MouseEvent).clientY));
      end(true);
    };
    const onCancel = () => end(false);
    const onKey = (e: Event) => {
      if ((e as KeyboardEvent).key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      end(false);
    };
    win.addEventListener('pointermove', onParentMove);
    win.addEventListener('pointerup', onParentUp);
    win.addEventListener('pointercancel', onCancel);
    win.addEventListener('keydown', onKey, true);
    frameDoc?.addEventListener('pointermove', onFrameMove);
    frameDoc?.addEventListener('pointerup', onFrameUp);
    frameDoc?.addEventListener('pointercancel', onCancel);
    frameDoc?.addEventListener('keydown', onKey, true);
    cleanup.current = () => {
      win.removeEventListener('pointermove', onParentMove);
      win.removeEventListener('pointerup', onParentUp);
      win.removeEventListener('pointercancel', onCancel);
      win.removeEventListener('keydown', onKey, true);
      frameDoc?.removeEventListener('pointermove', onFrameMove);
      frameDoc?.removeEventListener('pointerup', onFrameUp);
      frameDoc?.removeEventListener('pointercancel', onCancel);
      frameDoc?.removeEventListener('keydown', onKey, true);
    };
    if (active) show(origin);
  }, [end, follow, show]);

  /** A press on a block or its handle: the drag starts after 4 px. `origin` is in layer coordinates. */
  const press = useCallback((source: DragSource, origin: Point) => begin(source, origin, false), [begin]);
  /** A drag that starts now (from the block library). */
  const start = useCallback((source: DragSource, origin: Point) => begin(source, origin, true), [begin]);
  const cancel = useCallback(() => end(false), [end]);

  useEffect(() => () => {
    cleanup.current?.();
    stopScroll();
  }, []);

  return { drag, press, start, cancel, justDragged: () => justDragged.current };
}
