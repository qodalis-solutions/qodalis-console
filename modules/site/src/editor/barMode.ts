import { useLayoutEffect, useState, type RefObject } from 'react';

/** The editor's width from which the bar shows everything in one row (below it the secondary actions go into the More menu). */
export const BAR_WIDE = 1280;
/** The editor's width from which the device buttons carry their names. */
export const BAR_LABELS = 1440;
/** Below this width the page's state is a dot, not a word. */
export const BAR_TINY = 900;

export interface BarMode {
  /** At least 1280 px: View and the device names are in the bar. */
  wide: boolean;
  /** Under 900 px: the state of the page is a dot. */
  tiny: boolean;
  labels: boolean;
}

/** What the bar shows at the width of the editor (0, not measured yet: everything). */
export function barMode(width: number): BarMode {
  if (!(width > 0)) return { wide: true, tiny: false, labels: true };
  return { wide: width >= BAR_WIDE, tiny: width < BAR_TINY, labels: width >= BAR_LABELS };
}

/** Below this width of the editor the left panel (Layers, Blocks) is a drawer over the page, and the right panel is narrower. */
export const PANELS_DRAWER = 1100;
/** Below this width the editor keeps its own small-screen rules (no drawer). */
export const PANELS_MIN = 760;

/** Whether the left panel is a drawer at the width of the editor (0, not measured yet: no). */
export const panelsDrawer = (width: number): boolean => width >= PANELS_MIN && width < PANELS_DRAWER;

/**
 * The width of an element, kept up to date (0 until measured; jsdom never measures): the editor's root (`host: 'self'`) or the
 * parent of `ref` (`'parent'`, for the bar inside the root). `enabled: false` measures nothing.
 */
export function useEditorWidth(ref: RefObject<HTMLElement | null>, host: 'self' | 'parent' = 'parent', enabled = true): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = host === 'parent' ? (ref.current?.parentElement ?? ref.current) : ref.current;
    if (!el || !enabled) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, host, enabled]);
  return width;
}
