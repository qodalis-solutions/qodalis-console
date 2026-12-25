import { EVERY_ID, type MapModel } from './mapModel';

export interface Rect { x: number; y: number; width: number; height: number }

export const NODE_HEIGHT = 46;
export const ROW_GAP = 8;
/** The height of the column titles above the nodes. */
export const HEAD = 30;
const STEP = NODE_HEIGHT + ROW_GAP;
/** Below this width the columns do not fit: the map gives way to the lists. */
export const MIN_DIAGRAM_WIDTH = 640;

export interface MapLayout {
  width: number;
  height: number;
  /** Node id → its box. */
  rects: Map<string, Rect>;
  /** Edge id → the path of its curve (from the right edge of the left node to the left edge of the right one). */
  paths: Map<string, string>;
  /** The x of each column's left edge and its width. */
  columns: { x: number; width: number }[];
}

/** The curve between two boxes: leaves the right edge horizontally, enters the left edge horizontally. */
export function curve(from: Rect, to: Rect): string {
  const x1 = from.x + from.width;
  const y1 = from.y + from.height / 2;
  const x2 = to.x;
  const y2 = to.y + to.height / 2;
  const dx = Math.max(24, (x2 - x1) / 2);
  return `M${x1} ${y1}C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}`;
}

/** Top of each box when the boxes want to be at `desired` (in order) and may not overlap: pushed down, never up. */
export function place(desired: readonly number[], from = HEAD): number[] {
  const ys: number[] = [];
  let floor = from;
  for (const want of desired) {
    const y = Math.max(want, floor);
    ys.push(y);
    floor = y + STEP;
  }
  return ys;
}

/**
 * Where everything goes at a given width: types in a column in their order, each publisher level with the middle of its
 * types, each subscriber level with the middle of the types it joins (pushed down where they would overlap), the "every
 * event" mark after the last type. Pure: the view draws what this says, so lines need no measuring of the page.
 */
export function layoutMap(model: MapModel, width: number): MapLayout {
  const gap = Math.max(40, Math.min(120, Math.round(width * 0.1)));
  const colWidth = Math.max(120, Math.floor((width - 2 * gap) / 3));
  const columns = [0, 1, 2].map(i => ({ x: i * (colWidth + gap), width: colWidth }));
  const rects = new Map<string, Rect>();
  const box = (col: number, y: number): Rect => ({ x: columns[col].x, y, width: colWidth, height: NODE_HEIGHT });
  const centre = (id: string) => rects.get(id)!.y + NODE_HEIGHT / 2;

  const typeYs = place(model.types.map((_, i) => HEAD + i * STEP));
  model.types.forEach((t, i) => rects.set(t.id, box(1, typeYs[i])));
  if (model.every) rects.set(EVERY_ID, box(1, (typeYs.length ? typeYs[typeYs.length - 1] + STEP : HEAD) + (model.types.length ? ROW_GAP : 0)));

  const middle = (ids: string[]): number | null => {
    const found = ids.filter(id => rects.has(id));
    return found.length === 0 ? null : found.reduce((sum, id) => sum + centre(id), 0) / found.length - NODE_HEIGHT / 2;
  };
  // Publishers: level with their types
  const pubYs = place(model.publishers.map((p, i) => middle(model.edges.filter(e => e.from === p.id).map(e => e.to)) ?? HEAD + i * STEP));
  model.publishers.forEach((p, i) => rects.set(p.id, box(0, pubYs[i])));
  // Subscribers: level with the types they join; one that joins none follows the previous one
  let last = HEAD - STEP;
  const subWant = model.subscribers.map(s => {
    const ends = model.edges.filter(e => e.to === s.id).map(e => e.from);
    const want = middle(ends) ?? last + STEP;
    last = Math.max(last, want);
    return want;
  });
  const subYs = place(subWant);
  model.subscribers.forEach((s, i) => rects.set(s.id, box(2, subYs[i])));

  const paths = new Map<string, string>();
  for (const e of model.edges) paths.set(e.id, curve(rects.get(e.from)!, rects.get(e.to)!));
  const bottom = Math.max(HEAD, ...[...rects.values()].map(r => r.y + r.height));
  return { width: columns[2].x + colWidth, height: bottom + 4, rects, paths, columns };
}
