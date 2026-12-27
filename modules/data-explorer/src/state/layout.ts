import { isRecord, readJson, STORAGE_PREFIX, writeJson } from './storage';

export type Layout = {
  leftWidth: number;
  leftCollapsed: boolean;
  /** The height of the editor area in pixels once the reader dragged the divider; null: the default share of the height (see `defaultEditorHeight`). */
  editorHeight: number | null;
  maximized: 'editor' | 'results' | null;
  /** The Saved and History lists under the tree: open or collapsed. */
  savedOpen: boolean;
  historyOpen: boolean;
};

export const DEFAULT_LAYOUT: Layout = { leftWidth: 288, leftCollapsed: false, editorHeight: null, maximized: null, savedOpen: true, historyOpen: false };

export const LEFT_WIDTH_RANGE = { min: 200, max: 560 } as const;
export const EDITOR_HEIGHT_RANGE = { min: 120, max: 1200 } as const;
const LEGACY_EDITOR_HEIGHT = 260;

/** The least the results area keeps when the editor grows. */
export const RESULTS_MIN_HEIGHT = 120;
/** The editor area's share of the height by default, and the least it gets by default (about ten editor lines and the bar). */
export const EDITOR_DEFAULT_SHARE = 0.45;
export const EDITOR_DEFAULT_MIN = 300;

/** The editor area's height for a column of `available` pixels: 45% of it, never less than room for ten lines and the bar, never so much that the results lose their minimum. */
export function defaultEditorHeight(available: number): number {
  const room = Math.max(EDITOR_HEIGHT_RANGE.min, available - RESULTS_MIN_HEIGHT);
  return Math.round(Math.min(room, Math.max(EDITOR_DEFAULT_MIN, available * EDITOR_DEFAULT_SHARE)));
}

const LAYOUT_KEY = `${STORAGE_PREFIX}layout`;

const clamp = (value: unknown, range: { min: number; max: number }, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(range.max, Math.max(range.min, Math.round(value))) : fallback;

/** A layout with every field valid: missing or wrong ones take the default, the sizes are cut to their range. */
export function clampLayout(value: unknown): Layout {
  const v = isRecord(value) ? value : {};
  return {
    leftWidth: clamp(v.leftWidth, LEFT_WIDTH_RANGE, DEFAULT_LAYOUT.leftWidth),
    leftCollapsed: typeof v.leftCollapsed === 'boolean' ? v.leftCollapsed : DEFAULT_LAYOUT.leftCollapsed,
    // 260 was the old fixed default, kept by every browser that never dragged the divider: it means "not chosen"
    editorHeight: typeof v.editorHeight === 'number' && Number.isFinite(v.editorHeight) && v.editorHeight !== LEGACY_EDITOR_HEIGHT ? clamp(v.editorHeight, EDITOR_HEIGHT_RANGE, EDITOR_HEIGHT_RANGE.min) : null,
    maximized: v.maximized === 'editor' || v.maximized === 'results' ? v.maximized : null,
    savedOpen: typeof v.savedOpen === 'boolean' ? v.savedOpen : DEFAULT_LAYOUT.savedOpen,
    historyOpen: typeof v.historyOpen === 'boolean' ? v.historyOpen : DEFAULT_LAYOUT.historyOpen,
  };
}

export function loadLayout(): Layout {
  return clampLayout(readJson(LAYOUT_KEY));
}

/** Keeps the layout; never throws. */
export function saveLayout(layout: Layout): void {
  writeJson(LAYOUT_KEY, layout);
}
