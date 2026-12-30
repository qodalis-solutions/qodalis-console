import type { BlockCategory, Catalog, PageDocument } from '@qodalis/site-engine';
import { MAX_BLOCKS, canDrop, countBlocks, findBlock, type FlatRow, type Target } from '../model';
import { CATEGORIES, problemOf, type DropPlan } from '../outlineModel';
import type { Slot } from './geometry';

/**
 * The block an arrow key selects, in document order: Down the next one, Up the previous one, Left the parent, Right the first child.
 * `undefined`: nothing to change. With nothing selected, Down and Right select the first block.
 */
export function arrowSelection(rows: FlatRow[], selectedId: string | null, key: string): string | undefined {
  if (rows.length === 0) return undefined;
  const index = selectedId ? rows.findIndex(r => r.block.id === selectedId) : -1;
  if (index < 0) return key === 'ArrowDown' || key === 'ArrowRight' ? rows[0].block.id : undefined;
  switch (key) {
    case 'ArrowDown':
      return rows[index + 1]?.block.id;
    case 'ArrowUp':
      return rows[index - 1]?.block.id;
    case 'ArrowLeft':
      return rows[index].parentId ?? undefined;
    case 'ArrowRight':
      return rows[index].block.children?.[0]?.id;
    default:
      return undefined;
  }
}

export type PickerProblem = 'limit' | 'not_allowed';
export interface PickerEntry {
  type: string;
  title: string;
  description: string;
  category: BlockCategory;
  problem: PickerProblem | null;
}
export interface PickerGroup {
  category: BlockCategory;
  entries: PickerEntry[];
}

/**
 * The blocks the picker lists for a place in the page (`parentId`): grouped by category, filtered by the search text (title, type and
 * description), without the blocks that only exist on item pages when the page is an ordinary one; a block that cannot go there
 * is listed with its `problem`.
 */
export function pickerGroups(
  doc: PageDocument,
  catalog: Catalog,
  parentId: string | null,
  pageKind: 'page' | 'item',
  query: string,
  words: { title: (type: string, fallback: string) => string; description: (type: string) => string },
): PickerGroup[] {
  const text = query.trim().toLowerCase();
  const full = countBlocks(doc) + 1 > MAX_BLOCKS;
  const entries: PickerEntry[] = catalog.blocks
    .filter(block => pageKind === 'item' || !block.itemPageOnly)
    .map(block => ({
      type: block.type,
      title: words.title(block.type, block.title),
      description: words.description(block.type),
      category: block.category,
      problem: full ? ('limit' as const) : canDrop(doc, catalog, { type: block.type }, parentId) ? null : ('not_allowed' as const),
    }))
    .filter(e => !text || e.title.toLowerCase().includes(text) || e.type.toLowerCase().includes(text) || e.description.toLowerCase().includes(text));
  return CATEGORIES.map(category => ({ category, entries: entries.filter(e => e.category === category) })).filter(g => g.entries.length > 0);
}

/** The drop plan (as the outline's) of moving `activeId` to a slot: the index counts after the block left its list. Null when the block is unknown. */
export function planForSlot(doc: PageDocument, catalog: Catalog, activeId: string, slot: Slot): DropPlan | null {
  const active = findBlock(doc, activeId);
  if (!active) return null;
  let index = slot.index;
  if (active.parentId === slot.parentId && active.index < index) index -= 1;
  const target: Target = { parentId: slot.parentId, index: slot.empty ? undefined : index };
  const valid = canDrop(doc, catalog, { moveId: activeId }, slot.parentId);
  return {
    overId: slot.overId ?? activeId,
    zone: slot.zone,
    target,
    valid,
    reason: valid ? undefined : problemOf(doc, activeId, slot.parentId),
  };
}

/** Whether the plan puts the block where it already is. */
export function isNoop(doc: PageDocument, activeId: string, plan: DropPlan): boolean {
  const active = findBlock(doc, activeId);
  return !!active && active.parentId === (plan.target.parentId ?? null) && active.index === plan.target.index;
}
