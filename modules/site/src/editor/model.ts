import { hiddenDevices, setHiddenDevices, setStyleValue, type Layer } from './styleModel';
import { newBlock, type BlockDefinition, type BlockNode, type Catalog, type PageDocument } from '@qodalis/site-engine';

/** The limits of a document (the engine's: 300 blocks in all, depth 3 with a top-level block at depth 1). */
export const MAX_BLOCKS = 300;
export const MAX_DEPTH = 3;

export type Device = 'mobile' | 'tablet' | 'desktop';
export const DEVICES: Device[] = ['mobile', 'tablet', 'desktop'];

/** Where a block goes: into `parentId` (null / absent: the top level) at `index` (absent: the end). */
export interface Target {
  parentId?: string | null;
  index?: number;
}

export interface Found {
  block: BlockNode;
  parentId: string | null;
  index: number;
  /** 1 for a top-level block. */
  depth: number;
}

export interface FlatRow extends Found {
  /** The validation path of the block: `blocks[2].children[0]`. */
  path: string;
}

const definitionOf = (catalog: Catalog, type: string): BlockDefinition | undefined => catalog.blocks.find(b => b.type === type);

/** Finds a block anywhere in the document. */
export function findBlock(doc: PageDocument, id: string): Found | undefined {
  const walk = (list: BlockNode[], parentId: string | null, depth: number): Found | undefined => {
    for (let index = 0; index < list.length; index++) {
      const block = list[index];
      if (block.id === id) return { block, parentId, index, depth };
      if (block.children?.length) {
        const found = walk(block.children, block.id, depth + 1);
        if (found) return found;
      }
    }
    return undefined;
  };
  return walk(doc.blocks, null, 1);
}

/** Every block in document order (parents before their children): the outline. */
export function flatten(doc: PageDocument): FlatRow[] {
  const rows: FlatRow[] = [];
  const walk = (list: BlockNode[], parentId: string | null, depth: number, prefix: string) => {
    list.forEach((block, index) => {
      const path = prefix ? `${prefix}.children[${index}]` : `blocks[${index}]`;
      rows.push({ block, parentId, index, depth, path });
      if (block.children?.length) walk(block.children, block.id, depth + 1, path);
    });
  };
  walk(doc.blocks, null, 1, '');
  return rows;
}

/** The blocks of a list, nested ones included. */
export const countList = (list: BlockNode[]): number => list.reduce((sum, block) => sum + 1 + (block.children ? countList(block.children) : 0), 0);
export const countBlocks = (doc: PageDocument): number => countList(doc.blocks);
export const countBlock = (block: BlockNode): number => countList([block]);

/** The depth of a subtree: 1 for a block without children. */
export const heightOf = (block: BlockNode): number => 1 + (block.children?.length ? Math.max(...block.children.map(heightOf)) : 0);

/** Every id used in the document. */
export function allIds(doc: PageDocument): Set<string> {
  return new Set(flatten(doc).map(row => row.block.id));
}

/** Whether a block of `childType` may sit directly in a block of `parentType` (null: the top level) that is at `parentDepth` (0 for the top level). */
export function canContain(catalog: Catalog, parentType: string | null, childType: string, parentDepth: number): boolean {
  if (!definitionOf(catalog, childType)) return false;
  if (parentType === null) return true;
  if (parentDepth + 1 > MAX_DEPTH) return false;
  const parent = definitionOf(catalog, parentType);
  if (!parent?.container) return false;
  return parent.allowedChildren ? parent.allowedChildren.includes(childType) : childType !== 'section';
}

/** Whether every block of the subtree (and the root itself) may sit where it would be; `parentDepth` is the depth of the new parent. */
function subtreeFits(catalog: Catalog, parentType: string | null, parentDepth: number, block: BlockNode): boolean {
  if (!canContain(catalog, parentType, block.type, parentDepth)) return false;
  if (!block.children?.length) return true;
  return block.children.every(child => subtreeFits(catalog, block.type, parentDepth + 1, child));
}

const isDescendantOrSelf = (block: BlockNode, id: string): boolean => block.id === id || !!block.children?.some(child => isDescendantOrSelf(child, id));

/**
 * Whether a drop is allowed: `moveId` an existing block (not into itself or its descendants, the whole subtree must fit the depth
 * and the container rules), or `type` a new block (also checks the 300 limit), into `parentId` (null: the top level).
 */
export function canDrop(doc: PageDocument, catalog: Catalog, what: { moveId?: string; type?: string }, parentId: string | null): boolean {
  let parentType: string | null = null;
  let parentDepth = 0;
  if (parentId !== null) {
    const parent = findBlock(doc, parentId);
    if (!parent) return false;
    parentType = parent.block.type;
    parentDepth = parent.depth;
  }
  if (what.moveId !== undefined) {
    const moving = findBlock(doc, what.moveId);
    if (!moving) return false;
    if (parentId !== null && isDescendantOrSelf(moving.block, parentId)) return false;
    return subtreeFits(catalog, parentType, parentDepth, moving.block);
  }
  if (what.type !== undefined) {
    if (countBlocks(doc) + 1 > MAX_BLOCKS) return false;
    return canContain(catalog, parentType, what.type, parentDepth);
  }
  return false;
}

/** Why a block (with its children) cannot be inserted into `parentId`, or null when it can. */
export function insertProblem(doc: PageDocument, catalog: Catalog, block: BlockNode, parentId: string | null): 'not_allowed' | 'limit' | null {
  let parentType: string | null = null;
  let parentDepth = 0;
  if (parentId !== null) {
    const parent = findBlock(doc, parentId);
    if (!parent) return 'not_allowed';
    parentType = parent.block.type;
    parentDepth = parent.depth;
  }
  if (!subtreeFits(catalog, parentType, parentDepth, block)) return 'not_allowed';
  if (countBlocks(doc) + countBlock(block) > MAX_BLOCKS) return 'limit';
  return null;
}

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
function freshId(used: Set<string>): string {
  for (;;) {
    let id = 'b';
    for (let i = 0; i < 10; i++) id += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    if (!used.has(id)) return id;
  }
}

/**
 * A copy of the block (children included) whose ids are not in `usedIds`: an id is kept when unused, else replaced by a fresh one.
 * The ids of the result are added to `usedIds`, so several blocks can be re-identified one after the other.
 */
export function reid(block: BlockNode, usedIds: Set<string>): BlockNode {
  let id = block.id;
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(id) || usedIds.has(id)) id = freshId(usedIds);
  usedIds.add(id);
  const copy: BlockNode = { ...block, id };
  if (block.children) copy.children = block.children.map(child => reid(child, usedIds));
  return copy;
}

/** Replaces the children list of `parentId` (null: the top level) with `fn(list)`; returns the same document when `fn` returns the same list. */
function withList(doc: PageDocument, parentId: string | null, fn: (list: BlockNode[]) => BlockNode[]): PageDocument {
  if (parentId === null) {
    const blocks = fn(doc.blocks);
    return blocks === doc.blocks ? doc : { ...doc, blocks };
  }
  const walk = (list: BlockNode[]): BlockNode[] => {
    let changed = false;
    const next = list.map(block => {
      if (block.id === parentId) {
        const children = fn(block.children ?? []);
        if (children === (block.children ?? [])) return block;
        changed = true;
        return { ...block, children };
      }
      if (!block.children?.length) return block;
      const children = walk(block.children);
      if (children === block.children) return block;
      changed = true;
      return { ...block, children };
    });
    return changed ? next : list;
  };
  const blocks = walk(doc.blocks);
  return blocks === doc.blocks ? doc : { ...doc, blocks };
}

/** Replaces one block (found by id) by `fn(block)`; the same document when `fn` returns the same block or the block is absent. */
function withBlock(doc: PageDocument, id: string, fn: (block: BlockNode) => BlockNode): PageDocument {
  const walk = (list: BlockNode[]): BlockNode[] => {
    let changed = false;
    const next = list.map(block => {
      if (block.id === id) {
        const updated = fn(block);
        if (updated !== block) changed = true;
        return updated;
      }
      if (!block.children?.length) return block;
      const children = walk(block.children);
      if (children === block.children) return block;
      changed = true;
      return { ...block, children };
    });
    return changed ? next : list;
  };
  const blocks = walk(doc.blocks);
  return blocks === doc.blocks ? doc : { ...doc, blocks };
}

const clampIndex = (index: number | undefined, length: number) => (index === undefined || !Number.isFinite(index) ? length : Math.max(0, Math.min(length, Math.trunc(index))));

function insertAt(doc: PageDocument, block: BlockNode, parentId: string | null, index: number | undefined): PageDocument {
  return withList(doc, parentId, list => {
    const at = clampIndex(index, list.length);
    return [...list.slice(0, at), block, ...list.slice(at)];
  });
}

/** Adds a new block of `type` (its defaults from the engine). Returns the same document and id '' when it is not allowed there. */
export function addBlock(doc: PageDocument, catalog: Catalog, type: string, target: Target = {}): { doc: PageDocument; id: string } {
  const parentId = target.parentId ?? null;
  if (!canDrop(doc, catalog, { type }, parentId)) return { doc, id: '' };
  let block: BlockNode;
  try {
    block = newBlock(type);
  } catch {
    // Not one of the engine's blocks: an own block of the site's theme or of a plugin's pack, made from its catalogue entry
    const def = catalog.blocks.find(b => b.type === type);
    if (!def) return { doc, id: '' };
    block = blockOf(def);
  }
  block = reid(block, allIds(doc));
  return { doc: insertAt(doc, block, parentId, target.index), id: block.id };
}

/** A new block of an own block type: its fields' defaults as settings, no children yet when it is a container (`reid` gives it its id). */
export function blockOf(def: Catalog['blocks'][number]): BlockNode {
  const settings: Record<string, unknown> = {};
  for (const f of def.fields) if (f.default !== undefined) settings[f.name] = structuredClone(f.default);
  const block: BlockNode = { id: '', type: def.type, settings };
  if (def.container) block.children = [];
  return block;
}

/** Inserts an existing block (paste, duplicate); its ids (and its children's) are kept when unused in the document, else replaced. Returns the same document and id '' when not allowed. */
export function insertBlock(doc: PageDocument, catalog: Catalog, block: BlockNode, target: Target = {}): { doc: PageDocument; id: string } {
  const parentId = target.parentId ?? null;
  if (insertProblem(doc, catalog, block, parentId)) return { doc, id: '' };
  const copy = reid(block, allIds(doc));
  return { doc: insertAt(doc, copy, parentId, target.index), id: copy.id };
}

/** Replaces the block `id` (with its children) by `block`; the same document when the id is unknown. */
export function replaceBlock(doc: PageDocument, id: string, block: BlockNode): PageDocument {
  return withBlock(doc, id, () => block);
}

/** Removes a block with its children. The same document when the id is unknown. */
export function removeBlock(doc: PageDocument, id: string): PageDocument {
  const found = findBlock(doc, id);
  if (!found) return doc;
  return withList(doc, found.parentId, list => list.filter(block => block.id !== id));
}

/** Moves a block (with its children); `index` counts in the destination list after the block was taken out of it. The same document when not allowed or when nothing changes. */
export function moveBlock(doc: PageDocument, catalog: Catalog, id: string, target: Target = {}): PageDocument {
  const found = findBlock(doc, id);
  if (!found) return doc;
  const parentId = target.parentId ?? null;
  if (!canDrop(doc, catalog, { moveId: id }, parentId)) return doc;
  const removed = removeBlock(doc, id);
  const destination = parentId === null ? removed.blocks : (findBlock(removed, parentId)?.block.children ?? []);
  const at = clampIndex(target.index, destination.length);
  if (parentId === found.parentId && at === found.index) return doc;
  return insertAt(removed, found.block, parentId, at);
}

/** Moves a block into the end of its previous sibling when that one can contain it. */
export function nestBlock(doc: PageDocument, catalog: Catalog, id: string): PageDocument {
  const found = findBlock(doc, id);
  if (!found || found.index === 0) return doc;
  const siblings = found.parentId === null ? doc.blocks : (findBlock(doc, found.parentId)?.block.children ?? []);
  const previous = siblings[found.index - 1];
  if (!previous) return doc;
  return moveBlock(doc, catalog, id, { parentId: previous.id });
}

/** Moves a block out of its parent, right after the parent. */
export function unnestBlock(doc: PageDocument, catalog: Catalog, id: string): PageDocument {
  const found = findBlock(doc, id);
  if (!found || found.parentId === null) return doc;
  const parent = findBlock(doc, found.parentId);
  if (!parent) return doc;
  return moveBlock(doc, catalog, id, { parentId: parent.parentId, index: parent.index + 1 });
}

/** Moves a block up (negative `delta`) or down among its siblings; it stops at the ends. */
export function moveBy(doc: PageDocument, catalog: Catalog, id: string, delta: number): PageDocument {
  const found = findBlock(doc, id);
  if (!found || delta === 0) return doc;
  const siblings = found.parentId === null ? doc.blocks : (findBlock(doc, found.parentId)?.block.children ?? []);
  const index = Math.max(0, Math.min(siblings.length - 1, found.index + Math.trunc(delta)));
  if (index === found.index) return doc;
  return moveBlock(doc, catalog, id, { parentId: found.parentId, index });
}

/** A deep copy (fresh ids all through) inserted right after the original. The same document and id '' when it does not fit (the 300 limit). */
export function duplicateBlock(doc: PageDocument, catalog: Catalog, id: string): { doc: PageDocument; id: string } {
  const found = findBlock(doc, id);
  if (!found) return { doc, id: '' };
  return insertBlock(doc, catalog, found.block, { parentId: found.parentId, index: found.index + 1 });
}

/** Hides or shows a block on a device: `style.<layer>.hidden` (the legacy `hideOn` of the block is moved into `style` first). */
export function toggleHide(doc: PageDocument, id: string, device: Device): PageDocument {
  return withBlock(doc, id, block => {
    const now = hiddenDevices(block);
    return setHiddenDevices(block, now.includes(device) ? now.filter(d => d !== device) : [...now, device]);
  });
}

/** Hides the block on exactly these devices (see `setHiddenDevices`). */
export const setHidden = (doc: PageDocument, id: string, devices: readonly Device[]): PageDocument => withBlock(doc, id, block => setHiddenDevices(block, devices));

/** Sets or removes (`undefined`) one style key of one layer of a block. */
export const setStyle = (doc: PageDocument, id: string, layer: Layer, key: string, value: string | boolean | undefined): PageDocument => withBlock(doc, id, block => setStyleValue(block, layer, key, value));

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Merges `patch` into the block's settings; a value of `undefined` removes the key. The same document when nothing changes. */
export function updateSettings(doc: PageDocument, id: string, patch: Record<string, unknown>): PageDocument {
  return withBlock(doc, id, block => {
    const settings = { ...block.settings };
    let changed = false;
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) {
        if (key in settings) {
          delete settings[key];
          changed = true;
        }
      } else if (!(key in settings) || !same(settings[key], value)) {
        settings[key] = value;
        changed = true;
      }
    }
    return changed ? { ...block, settings } : block;
  });
}

/** Replaces the block's settings. */
export function setSettings(doc: PageDocument, id: string, settings: Record<string, unknown>): PageDocument {
  return withBlock(doc, id, block => (same(block.settings, settings) ? block : { ...block, settings: { ...settings } }));
}

/** What to select after removing a block: the next sibling, else the previous one, else the parent, else null. */
export function nextSelectionAfterRemove(doc: PageDocument, id: string): string | null {
  const found = findBlock(doc, id);
  if (!found) return null;
  const siblings = found.parentId === null ? doc.blocks : (findBlock(doc, found.parentId)?.block.children ?? []);
  return siblings[found.index + 1]?.id ?? siblings[found.index - 1]?.id ?? found.parentId;
}
