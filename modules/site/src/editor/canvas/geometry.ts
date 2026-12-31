import type { BlockNode, PageDocument } from '@qodalis/site-engine';
import { findBlock } from '../model';

/** A rectangle. In the canvas every rectangle is in "layer" coordinates: the frame's own viewport, times the frame's scale. */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface Point {
  x: number;
  y: number;
}

export const rightOf = (r: Rect) => r.left + r.width;
export const bottomOf = (r: Rect) => r.top + r.height;
export const contains = (r: Rect, x: number, y: number) => x >= r.left && x <= rightOf(r) && y >= r.top && y <= bottomOf(r);
export const scaleRect = (r: Rect, scale: number): Rect => ({ left: r.left * scale, top: r.top * scale, width: r.width * scale, height: r.height * scale });

/** The ids of the blocks around `el`, outermost first, innermost (the block of `el` itself, or the closest one above it) last. */
export function ancestorChain(el: Element | null | undefined): string[] {
  const ids: string[] = [];
  let cur = el?.closest?.('[data-block-id]') ?? null;
  while (cur) {
    const id = cur.getAttribute('data-block-id');
    if (id) ids.unshift(id);
    cur = cur.parentElement?.closest('[data-block-id]') ?? null;
  }
  return ids;
}

/** The rectangle of every block element of a frame document, by block id, times `scale`. */
export function collectRects(doc: Document, scale = 1): Map<string, Rect> {
  const rects = new Map<string, Rect>();
  doc.querySelectorAll('[data-block-id]').forEach(el => {
    const id = el.getAttribute('data-block-id');
    if (!id || rects.has(id)) return;
    const r = el.getBoundingClientRect();
    rects.set(id, scaleRect({ left: r.left, top: r.top, width: r.width, height: r.height }, scale));
  });
  return rects;
}

/**
 * The rectangles of the buttons that start an action, by block: the page draws a button of an action as `<form class="qs-action" action=".../<action id>">` holding the button, so each is found by
 * its form's address inside the block's element. The button's own rectangle when it has one, else the form's.
 */
export function actionButtonRects(doc: Document, blocks: ReadonlyArray<{ id: string; actionIds: readonly string[] }>, scale = 1): Array<{ blockId: string; actionId: string; rect: Rect }> {
  const out: Array<{ blockId: string; actionId: string; rect: Rect }> = [];
  for (const block of blocks) {
    const holder = doc.querySelector(`[data-block-id="${block.id}"]`);
    if (!holder) continue;
    for (const actionId of block.actionIds) {
      holder.querySelectorAll<HTMLFormElement>('form.qs-action').forEach(form => {
        if (!(form.getAttribute('action') ?? '').endsWith(`/${actionId}`)) return;
        const el = form.querySelector('button, .qs-btn, [type=submit]') ?? form;
        const r = el.getBoundingClientRect();
        out.push({ blockId: block.id, actionId, rect: scaleRect({ left: r.left, top: r.top, width: r.width, height: r.height }, scale) });
      });
    }
  }
  return out;
}

/** The disabled buttons of blocks whose link names no action yet (the page draws them disabled): where the canvas marks them. */
export function placeholderButtonRects(doc: Document, blockIds: readonly string[], scale = 1): Array<{ blockId: string; rect: Rect }> {
  const out: Array<{ blockId: string; rect: Rect }> = [];
  for (const blockId of blockIds) {
    doc.querySelector(`[data-block-id="${blockId}"]`)?.querySelectorAll('button.qs-btn[disabled]').forEach(el => {
      const r = el.getBoundingClientRect();
      out.push({ blockId, rect: scaleRect({ left: r.left, top: r.top, width: r.width, height: r.height }, scale) });
    });
  }
  return out;
}

/** The blocks from the top level down to `id` (empty when it is not in the document). */
export function pathTo(doc: PageDocument, id: string): BlockNode[] {
  const walk = (list: BlockNode[], trail: BlockNode[]): BlockNode[] | null => {
    for (const block of list) {
      if (block.id === id) return [...trail, block];
      const found = block.children?.length ? walk(block.children, [...trail, block]) : null;
      if (found) return found;
    }
    return null;
  };
  return walk(doc.blocks, []) ?? [];
}

/** The innermost block whose rectangle holds the point (null: none). */
export function deepestAt(doc: PageDocument, rects: Map<string, Rect>, x: number, y: number): string | null {
  const walk = (list: BlockNode[]): string | null => {
    for (const block of list) {
      const inner = block.children?.length ? walk(block.children) : null;
      if (inner) return inner;
      const r = rects.get(block.id);
      if (r && contains(r, x, y)) return block.id;
    }
    return null;
  };
  return walk(doc.blocks);
}

/** A place a block can be put: `index` in the children of `parentId` (null: the page), drawn as a line (or, for an empty container, its whole rectangle). */
export interface Slot {
  parentId: string | null;
  index: number;
  line: Rect;
  axis: 'x' | 'y';
  /** The container has no children: `line` is the container itself. */
  empty: boolean;
  /** The neighbour the slot is next to (the container for an empty one, null for an empty page). */
  overId: string | null;
  zone: 'before' | 'after' | 'inside';
}

const LINE = 2;
const overlapsY = (a: Rect, b: Rect) => a.top < bottomOf(b) && b.top < bottomOf(a);

/** Whether `b` sits to the right of `a` in the same row (the children of a columns block). */
export const sideBySide = (a: Rect, b: Rect) => b.left >= rightOf(a) - 1 && overlapsY(a, b);

/** Every place a block can be put among the children of `parentId`; `rootRect` is the page's area (used when the page has no blocks). */
export function slotsOf(doc: PageDocument, rects: Map<string, Rect>, parentId: string | null, rootRect: Rect | null = null): Slot[] {
  const children = parentId === null ? doc.blocks : (findBlock(doc, parentId)?.block.children ?? []);
  if (children.length === 0) {
    const area = parentId === null ? rootRect : (rects.get(parentId) ?? null);
    return area ? [{ parentId, index: 0, line: area, axis: 'y', empty: true, overId: parentId, zone: 'inside' }] : [];
  }
  const items = children.flatMap((block, index) => {
    const rect = rects.get(block.id);
    return rect ? [{ id: block.id, index, rect }] : [];
  });
  if (items.length === 0) return [];
  const axis: 'x' | 'y' = items.length > 1 && sideBySide(items[0].rect, items[1].rect) ? 'x' : 'y';
  const spanLeft = Math.min(...items.map(i => i.rect.left));
  const spanRight = Math.max(...items.map(i => rightOf(i.rect)));
  const spanTop = Math.min(...items.map(i => i.rect.top));
  const spanBottom = Math.max(...items.map(i => bottomOf(i.rect)));
  const lineAt = (at: number): Rect =>
    axis === 'y'
      ? { left: spanLeft, top: at - LINE / 2, width: spanRight - spanLeft, height: LINE }
      : { left: at - LINE / 2, top: spanTop, width: LINE, height: spanBottom - spanTop };
  const start = (r: Rect) => (axis === 'y' ? r.top : r.left);
  const end = (r: Rect) => (axis === 'y' ? bottomOf(r) : rightOf(r));
  const slots: Slot[] = items.map((item, j) => ({
    parentId,
    index: item.index,
    line: lineAt(j === 0 ? start(item.rect) : (end(items[j - 1].rect) + start(item.rect)) / 2),
    axis,
    empty: false,
    overId: item.id,
    zone: 'before',
  }));
  const last = items[items.length - 1];
  slots.push({ parentId, index: last.index + 1, line: lineAt(end(last.rect)), axis, empty: false, overId: last.id, zone: 'after' });
  return slots;
}

/** How far the point is from the slot: along the slot's axis, 0 for a point inside an empty container. */
export function slotDistance(slot: Slot, x: number, y: number): number {
  if (slot.empty) return contains(slot.line, x, y) ? 0 : Math.hypot(Math.max(slot.line.left - x, 0, x - rightOf(slot.line)), Math.max(slot.line.top - y, 0, y - bottomOf(slot.line)));
  return slot.axis === 'y' ? Math.abs(y - (slot.line.top + slot.line.height / 2)) : Math.abs(x - (slot.line.left + slot.line.width / 2));
}

/** The slot of the list that is nearest to the point (null for no slot). */
export function nearestSlot(slots: Slot[], x: number, y: number): { slot: Slot; distance: number } | null {
  let best: { slot: Slot; distance: number } | null = null;
  for (const slot of slots) {
    const distance = slotDistance(slot, x, y);
    if (!best || distance < best.distance) best = { slot, distance };
  }
  return best;
}

/** The lists the point can mean, innermost first: the container under it (when it is one), then every ancestor, and at last the page (null). */
export function levelsAt(doc: PageDocument, rects: Map<string, Rect>, containers: ReadonlySet<string>, x: number, y: number): (string | null)[] {
  const levels: (string | null)[] = [];
  const deepest = deepestAt(doc, rects, x, y);
  const found = deepest ? findBlock(doc, deepest) : undefined;
  if (found && containers.has(found.block.type)) levels.push(found.block.id);
  let parent = found ? found.parentId : null;
  while (parent !== null) {
    levels.push(parent);
    parent = findBlock(doc, parent)?.parentId ?? null;
  }
  levels.push(null);
  return levels;
}

export interface Insertion {
  slot: Slot;
  valid: boolean;
}

/**
 * Where a block dropped at the point goes: the nearest slot of the innermost list that accepts it (`accept(parentId)`), so a
 * section dropped over a column falls back to the page's top level; none accepts it: the innermost list's nearest slot, invalid.
 */
export function insertionAt(
  doc: PageDocument,
  rects: Map<string, Rect>,
  containers: ReadonlySet<string>,
  x: number,
  y: number,
  accept: (parentId: string | null) => boolean,
  rootRect: Rect | null = null,
): Insertion | null {
  let first: Insertion | null = null;
  for (const parentId of levelsAt(doc, rects, containers, x, y)) {
    const near = nearestSlot(slotsOf(doc, rects, parentId, rootRect), x, y);
    if (!near) continue;
    const insertion = { slot: near.slot, valid: accept(parentId) };
    if (insertion.valid) return insertion;
    first ??= insertion;
  }
  return first;
}

/** The slot near the point (within `threshold`) of the innermost list that has one: where a "+" handle shows. */
export function gapNear(
  doc: PageDocument,
  rects: Map<string, Rect>,
  containers: ReadonlySet<string>,
  x: number,
  y: number,
  threshold: number,
  rootRect: Rect | null = null,
): Slot | null {
  for (const parentId of levelsAt(doc, rects, containers, x, y)) {
    const near = nearestSlot(slotsOf(doc, rects, parentId, rootRect), x, y);
    if (near && near.distance <= threshold) return near.slot;
  }
  return null;
}

export interface Placement {
  left?: number;
  right?: number;
  top: number;
  /** `above` the block, `inside` it at its top (no room above), or `below` it (a block too low to carry a bar). */
  placement: 'above' | 'inside' | 'below';
}

export const isVisible = (rect: Rect, stage: { width: number; height: number }) =>
  bottomOf(rect) >= 0 && rect.top <= stage.height && rightOf(rect) >= 0 && rect.left <= stage.width;

/** A block narrower than this (canvas pixels) gets the name tag without its name (the icon only). */
export const NARROW_BLOCK = 360;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

export interface PlaceOptions {
  /** The bar's width, when known: it is kept inside the stage on the anchored side. */
  barWidth?: number;
}

/**
 * Where a bar of `height` goes over a block: above its top corner (`anchor` right or left), or, when the block is too near the top
 * of the stage, inside it (flipped); a block scrolled partly out at the top keeps the bar in view. The bar stays inside the stage
 * horizontally (`barWidth`). The block toolbar is placed by `placeToolbar`.
 */
export function placeBar(rect: Rect, stage: { width: number; height: number }, height: number, anchor: 'left' | 'right', options: PlaceOptions = {}): Placement {
  const { barWidth = 0 } = options;
  const above = rect.top - height;
  const top = above >= 0 ? above : Math.max(4, Math.min(rect.top + 4, Math.max(stage.height - height, 4)));
  const placement = above >= 0 ? 'above' : 'inside';
  if (anchor === 'right') {
    const width = stage.width > 0 ? stage.width : rightOf(rect);
    const edge = stage.width > 0 ? Math.min(rightOf(rect), stage.width) : rightOf(rect);
    const right = Math.max(0, width - edge);
    return { right: barWidth > 0 ? clamp(right, 0, Math.max(0, width - barWidth)) : right, top, placement };
  }
  const left = Math.max(0, rect.left);
  return { left: barWidth > 0 && stage.width > 0 ? clamp(left, 0, Math.max(0, stage.width - barWidth)) : left, top, placement };
}

/** The block's own toolbar, as `placeToolbar` placed it, for the name tag to keep clear of. */
export interface BarBox {
  placement: Placement['placement'];
  top: number;
  height: number;
  /** Distance from the stage's right edge, and the bar's width. */
  right: number;
  width: number;
}

/**
 * Where the name tag of the selected block goes: above its top-left corner when the free room above holds it (`free`, see `freeAbove`;
 * the tag then covers nothing); else inside the block's top edge, and never over the block's own toolbar: when the toolbar sits in the
 * same top band and the two would meet horizontally, the tag goes on the line under the toolbar.
 */
export function placeTag(rect: Rect, stage: { width: number; height: number }, height: number, width: number, free: number, bar: BarBox | null): Placement {
  if (free >= height + 2) return placeBar(rect, stage, height, 'left');
  const maxTop = Math.max(stage.height - height, 2);
  const left = Math.max(0, rect.left) + 2;
  let top = Math.max(2, Math.min(rect.top + 2, maxTop));
  if (bar && bar.placement === 'inside' && bar.width > 0) {
    const stageWidth = stage.width > 0 ? stage.width : rightOf(rect);
    const barLeft = stageWidth - bar.right - bar.width;
    const meets = left < barLeft + bar.width + 2 && left + width + 2 > barLeft && top < bar.top + bar.height + 2 && top + height + 2 > bar.top;
    if (meets) top = Math.max(2, Math.min(bar.top + bar.height + 2, maxTop));
  }
  return { left, top, placement: 'inside' };
}

/** The gap between the toolbar and the block (above or below it) and its inset when it sits inside the block's top edge. */
export const BAR_GAP = 4;
/** A block lower than this cannot carry the toolbar over it without hiding itself: the toolbar goes below it. */
export const SHORT_BLOCK = 56;

/** The ids of the blocks below `id` (its descendants). */
function descendantIds(doc: PageDocument, id: string): Set<string> {
  const out = new Set<string>();
  const walk = (list: BlockNode[]) => {
    for (const block of list) {
      out.add(block.id);
      if (block.children?.length) walk(block.children);
    }
  };
  const found = findBlock(doc, id)?.block;
  if (found?.children?.length) walk(found.children);
  return out;
}

/**
 * The free space above a block: the distance from its top to the bottom edge of the nearest visible block above it that is not its
 * ancestor or descendant and that overlaps it horizontally (or to the stage's top when there is none). Never negative.
 */
export function freeAbove(doc: PageDocument, rects: Map<string, Rect>, id: string, stage: { width: number; height: number }): number {
  const rect = rects.get(id);
  if (!rect) return 0;
  const related = new Set([...pathTo(doc, id).map(b => b.id), ...descendantIds(doc, id)]);
  let ceiling = 0;
  for (const [other, r] of rects) {
    if (related.has(other) || !isVisible(r, stage)) continue;
    if (!(r.left < rightOf(rect) && rect.left < rightOf(r))) continue;
    if (!(r.top < rect.top)) continue;
    ceiling = Math.max(ceiling, Math.min(bottomOf(r), rect.top));
  }
  return Math.max(0, rect.top - ceiling);
}

/**
 * Where the block toolbar (always the compact icon bar) goes, right aligned with the block and always inside the stage: above the
 * block when `free` (see `freeAbove`) holds the bar and a gap; else inside the block's top edge with an inset; below a block
 * shorter than `SHORT_BLOCK` (when the stage has room under it).
 */
export function placeToolbar(rect: Rect, stage: { width: number; height: number }, height: number, barWidth: number, free: number): Placement {
  const maxTop = stage.height > 0 ? Math.max(0, stage.height - height) : Number.POSITIVE_INFINITY;
  const below = bottomOf(rect) + BAR_GAP;
  let placement: Placement['placement'];
  let top: number;
  if (rect.height < SHORT_BLOCK && below <= maxTop) {
    placement = 'below';
    top = below;
  } else if (rect.height >= SHORT_BLOCK && free >= height + BAR_GAP) {
    placement = 'above';
    top = rect.top - height - BAR_GAP;
  } else {
    placement = 'inside';
    top = Math.max(rect.top, 0) + BAR_GAP;
  }
  top = clamp(top, 0, maxTop);
  const width = stage.width > 0 ? stage.width : rightOf(rect);
  const edge = Math.min(rightOf(rect), width) - (placement === 'inside' ? BAR_GAP : 0);
  const right = Math.max(0, width - edge);
  return { right: clamp(right, 0, Math.max(0, width - barWidth)), top, placement };
}

export const WALK_MS = 600;
export const WALK_PX = 4;
export interface ClickWalk {
  x: number;
  y: number;
  t: number;
  origin: string;
}

/**
 * What a click selects. `chain` is the path to the innermost block under the pointer (outermost first). A click on the block that
 * is selected selects its parent; further clicks at the same spot within 600 ms keep walking up the chain; anything else selects the
 * innermost block. A top-level block has no parent block: it stays selected.
 */
export function clickTarget(chain: string[], selectedId: string | null, prev: ClickWalk | null, now: number, x: number, y: number): { id: string | null; walk: ClickWalk | null } {
  if (chain.length === 0) return { id: null, walk: null };
  const deepest = chain[chain.length - 1];
  const sameSpot = !!prev && now - prev.t <= WALK_MS && Math.hypot(x - prev.x, y - prev.y) <= WALK_PX;
  const at = selectedId ? chain.indexOf(selectedId) : -1;
  if (at >= 0 && (selectedId === deepest || sameSpot)) {
    return { id: at > 0 ? chain[at - 1] : selectedId, walk: { x, y, t: now, origin: prev?.origin ?? deepest } };
  }
  return { id: deepest, walk: { x, y, t: now, origin: deepest } };
}

export const DRAG_PX = 4;
export const movedPast = (dx: number, dy: number, limit = DRAG_PX) => Math.hypot(dx, dy) >= limit;
