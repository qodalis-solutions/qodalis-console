import type { PageDocument } from '@qodalis/site-engine';
import { findBlock, type FlatRow } from './model';

// --- Layers: collapse

/** The rows that are on screen: the children of a collapsed block are left out (`rows` is the document in order, with depths). */
export function visibleRows(rows: FlatRow[], collapsed: ReadonlySet<string>): FlatRow[] {
  if (collapsed.size === 0) return rows;
  const shown: FlatRow[] = [];
  let skipBelow: number | null = null;
  for (const row of rows) {
    if (skipBelow !== null) {
      if (row.depth > skipBelow) continue;
      skipBelow = null;
    }
    shown.push(row);
    if (collapsed.has(row.block.id) && row.block.children?.length) skipBelow = row.depth;
  }
  return shown;
}

/** The ids of the blocks that hold `id`, nearest first. */
export function ancestorIds(doc: PageDocument, id: string): string[] {
  const out: string[] = [];
  let parent = findBlock(doc, id)?.parentId ?? null;
  while (parent) {
    out.push(parent);
    parent = findBlock(doc, parent)?.parentId ?? null;
  }
  return out;
}

/** `collapsed` without the ancestors of `id` (the same set when none of them is in it): the selected block is never hidden by a fold. */
export function reveal(collapsed: ReadonlySet<string>, doc: PageDocument, id: string): ReadonlySet<string> {
  if (collapsed.size === 0) return collapsed;
  const hidden = ancestorIds(doc, id).filter(a => collapsed.has(a));
  if (hidden.length === 0) return collapsed;
  const next = new Set(collapsed);
  for (const a of hidden) next.delete(a);
  return next;
}

/** `collapsed` with `id` folded or unfolded. */
export function toggled(collapsed: ReadonlySet<string>, id: string, fold?: boolean): ReadonlySet<string> {
  const want = fold ?? !collapsed.has(id);
  if (want === collapsed.has(id)) return collapsed;
  const next = new Set(collapsed);
  if (want) next.add(id);
  else next.delete(id);
  return next;
}

// --- Zoom

export type Zoom = 50 | 75 | 100 | 'fit';
export const ZOOMS: readonly Zoom[] = [50, 75, 100, 'fit'];
/** "Fit" never shrinks the page below this. */
export const MIN_FIT = 0.25;

/**
 * The scale the frame is drawn at: the chosen percentage, or for "Fit" what makes the device's width fit the stage (never above 100%;
 * the full-width device and a stage that is not measured yet stay at 100%).
 */
export function zoomScale(zoom: Zoom, deviceWidth: number | null, stageWidth: number): number {
  if (zoom !== 'fit') return zoom / 100;
  if (!deviceWidth || stageWidth <= 0) return 1;
  return Math.round(Math.max(MIN_FIT, Math.min(1, stageWidth / deviceWidth)) * 1000) / 1000;
}

export const isZoom = (value: unknown): value is Zoom => ZOOMS.includes(value as Zoom);

/** The zoom a device starts at (until the person chooses one): the desktop fits the stage, a phone and a tablet are at 100%. */
export const defaultZoom = (device: 'mobile' | 'tablet' | 'desktop'): Zoom => (device === 'desktop' ? 'fit' : 100);

/** A zoom kept in the session as text ("50", "fit"); null for anything else. */
export function parseZoom(value: string | null): Zoom | null {
  if (value === 'fit') return 'fit';
  const n = Number(value);
  return value !== null && isZoom(n) ? n : null;
}

// --- Save state

export type SaveState = 'saved' | 'unsaved' | 'saving' | 'invalid';

export function saveState(p: { saving: boolean; dirty: boolean; invalid: boolean }): SaveState {
  if (p.saving) return 'saving';
  if (!p.dirty) return 'saved';
  return p.invalid ? 'invalid' : 'unsaved';
}

// --- Session memory (the right tab, full screen): this tab of the browser only

export function readSession(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeSession(key: string, value: string | null) {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch {
    // storage is off: the choice lasts until the editor closes
  }
}
