import type { BlockCategory, BlockNode, Catalog, PageDocument } from '@qodalis/site-engine';
import { MAX_BLOCKS, MAX_DEPTH, canDrop, countBlocks, findBlock, heightOf, moveBlock, nestBlock, unnestBlock, type Target } from './model';

/** The order of the block groups in the library. */
export const CATEGORIES: BlockCategory[] = ['layout', 'content', 'media', 'marketing', 'form'];

/** The settings that say what a block is about, first match wins (the outline's one-line summary). */
export const SUMMARY_KEYS = ['title', 'text', 'label', 'caption', 'eyebrow', 'body', 'url'];

/** A one-line summary of a block: its first filled text setting, without markdown marks, at most 60 characters. */
export function summaryOf(block: BlockNode): string {
  for (const key of SUMMARY_KEYS) {
    const value = block.settings[key];
    if (typeof value !== 'string') continue;
    const text = value.replace(/[*_`#>[\]]/g, '').replace(/\s+/g, ' ').trim();
    if (text) return text.length > 60 ? `${text.slice(0, 59)}…` : text;
  }
  return '';
}

export type AddWhere = 'inside' | 'after' | 'end';
export type AddPlan = { target: Target; where: AddWhere } | { problem: 'limit' | 'not_allowed' | 'item_only' };

/**
 * Where a new block of `type` goes (a block that only exists on item pages goes nowhere on an ordinary page): inside the selected block when it is a container that accepts it (at its end), else right after
 * the selected block when its parent accepts it, with nothing selected at the end of the page.
 */
export function addTarget(doc: PageDocument, catalog: Catalog, selectedId: string | null, type: string, pageKind: 'page' | 'item' = 'page'): AddPlan {
  if (countBlocks(doc) + 1 > MAX_BLOCKS) return { problem: 'limit' };
  if (pageKind !== 'item' && catalog.blocks.find(b => b.type === type)?.itemPageOnly) return { problem: 'item_only' };
  const found = selectedId ? findBlock(doc, selectedId) : undefined;
  if (!found) return canDrop(doc, catalog, { type }, null) ? { target: { parentId: null }, where: 'end' } : { problem: 'not_allowed' };
  const container = catalog.blocks.find(b => b.type === found.block.type)?.container;
  if (container && canDrop(doc, catalog, { type }, found.block.id)) return { target: { parentId: found.block.id }, where: 'inside' };
  if (canDrop(doc, catalog, { type }, found.parentId)) return { target: { parentId: found.parentId, index: found.index + 1 }, where: 'after' };
  return { problem: 'not_allowed' };
}

/** Where pasted blocks go: the same rule as `addTarget`, tried block by block by `pasteBlocks`; a container takes them at its end. */
export function pasteTarget(doc: PageDocument, catalog: Catalog, selectedId: string | null): Target {
  const found = selectedId ? findBlock(doc, selectedId) : undefined;
  if (!found) return { parentId: null };
  const container = catalog.blocks.find(b => b.type === found.block.type)?.container;
  if (container) return { parentId: found.block.id };
  return { parentId: found.parentId, index: found.index + 1 };
}

export type DropZone = 'before' | 'after' | 'inside';
export type DropReason = 'self' | 'depth' | 'not_allowed';
export interface DropPlan {
  overId: string;
  zone: DropZone;
  target: Target;
  valid: boolean;
  reason?: DropReason;
}

const contains = (block: BlockNode, id: string): boolean => block.id === id || !!block.children?.some(child => contains(child, id));

export function problemOf(doc: PageDocument, activeId: string, parentId: string | null): DropReason {
  const moving = findBlock(doc, activeId);
  const parent = parentId === null ? undefined : findBlock(doc, parentId);
  if (moving && parentId !== null && contains(moving.block, parentId)) return 'self';
  if (moving && parent && parent.depth + heightOf(moving.block) > MAX_DEPTH) return 'depth';
  return 'not_allowed';
}

/**
 * What dropping block `activeId` on row `overId` does, from where the pointer is on the row (`ratio` 0 top .. 1 bottom): the top
 * quarter of a container, or the top half of any block, puts it before; the middle of a container that accepts it puts it
 * inside (at the end); the bottom puts it after (as the first child of an open container). Null when it is dropped on itself.
 */
export function planDrop(doc: PageDocument, catalog: Catalog, activeId: string, overId: string, ratio: number): DropPlan | null {
  if (activeId === overId) return null;
  const active = findBlock(doc, activeId);
  const over = findBlock(doc, overId);
  if (!active || !over) return null;
  const isContainer = !!catalog.blocks.find(b => b.type === over.block.type)?.container;
  const inside = isContainer && canDrop(doc, catalog, { moveId: activeId }, over.block.id);
  let zone: DropZone;
  if (inside && ratio >= 0.25 && ratio <= 0.75) zone = 'inside';
  else if (inside && ratio > 0.75 && over.block.children?.length) zone = 'inside';
  else zone = ratio < 0.5 ? 'before' : 'after';

  let parentId: string | null;
  let index: number | undefined;
  if (zone === 'inside') {
    parentId = over.block.id;
    index = ratio > 0.75 && over.block.children?.length ? 0 : undefined;
  } else {
    parentId = over.parentId;
    index = zone === 'before' ? over.index : over.index + 1;
    // moveBlock counts the index after the block left its list
    if (active.parentId === parentId && active.index < index) index -= 1;
  }
  const valid = canDrop(doc, catalog, { moveId: activeId }, parentId);
  return { overId, zone, target: { parentId, index }, valid, reason: valid ? undefined : problemOf(doc, activeId, parentId) };
}

export interface RowInfo {
  first: boolean;
  last: boolean;
  canNest: boolean;
  canUnnest: boolean;
}

/** What the selected block's row can do. */
export function rowInfo(doc: PageDocument, catalog: Catalog, id: string): RowInfo | null {
  const found = findBlock(doc, id);
  if (!found) return null;
  const siblings = found.parentId === null ? doc.blocks.length : (findBlock(doc, found.parentId)?.block.children?.length ?? 0);
  return {
    first: found.index === 0,
    last: found.index >= siblings - 1,
    canNest: found.index > 0 && nestBlock(doc, catalog, id) !== doc,
    canUnnest: found.parentId !== null && unnestBlock(doc, catalog, id) !== doc,
  };
}

/** Applies a plan (nothing changes for an invalid one). */
export const applyDrop = (doc: PageDocument, catalog: Catalog, activeId: string, plan: DropPlan): PageDocument =>
  plan.valid ? moveBlock(doc, catalog, activeId, plan.target) : doc;
