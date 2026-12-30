import type { BlockNode, Catalog, PageDocument } from '@qodalis/site-engine';
import { DEVICES, insertBlock, insertProblem, type Target } from './model';

export const CLIPBOARD_KEY = 'qd.site.clipboard';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Copies blocks (with their children) to localStorage, so they can be pasted into another page. Returns false when the storage refuses. */
export function copyBlocks(storage: StorageLike, blocks: BlockNode[]): boolean {
  try {
    storage.setItem(CLIPBOARD_KEY, JSON.stringify({ v: 1, blocks }));
    return true;
  } catch {
    return false;
  }
}

export function clearClipboard(storage: StorageLike): void {
  try {
    storage.removeItem(CLIPBOARD_KEY);
  } catch {
    // ignore
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

function clean(raw: unknown, catalog: Catalog): BlockNode | null {
  if (!isObject(raw) || typeof raw.type !== 'string') return null;
  const definition = catalog.blocks.find(b => b.type === raw.type);
  if (!definition) return null;
  const block: BlockNode = {
    id: typeof raw.id === 'string' ? raw.id : '',
    type: raw.type,
    settings: isObject(raw.settings) ? { ...raw.settings } : {},
  };
  if (Array.isArray(raw.hideOn)) {
    const hideOn = DEVICES.filter(d => (raw.hideOn as unknown[]).includes(d));
    if (hideOn.length) block.hideOn = hideOn;
  }
  if (definition.container) {
    block.children = Array.isArray(raw.children) ? raw.children.map(child => clean(child, catalog)).filter((b): b is BlockNode => b !== null) : [];
  }
  return block;
}

/** The blocks on the clipboard: garbage, another version, non-objects and unknown block types (nested too) are dropped; never throws. */
export function readClipboard(storage: StorageLike, catalog: Catalog): BlockNode[] {
  try {
    const text = storage.getItem(CLIPBOARD_KEY);
    if (!text) return [];
    const data: unknown = JSON.parse(text);
    if (!isObject(data) || data.v !== 1 || !Array.isArray(data.blocks)) return [];
    return data.blocks.map(block => clean(block, catalog)).filter((b): b is BlockNode => b !== null);
  } catch {
    return [];
  }
}

/** Pastes blocks one after the other from `target`; blocks that are not allowed there are skipped, the 300 limit stops the paste. Ids are replaced where they clash. */
export function pasteBlocks(doc: PageDocument, catalog: Catalog, blocks: BlockNode[], target: Target = {}): { doc: PageDocument; ids: string[] } {
  const parentId = target.parentId ?? null;
  const ids: string[] = [];
  let next = doc;
  let index = target.index;
  for (const block of blocks) {
    const problem = insertProblem(next, catalog, block, parentId);
    if (problem === 'limit') break;
    if (problem) continue;
    const result = insertBlock(next, catalog, block, { parentId, index });
    next = result.doc;
    ids.push(result.id);
    if (index !== undefined) index += 1;
  }
  return { doc: next, ids };
}
