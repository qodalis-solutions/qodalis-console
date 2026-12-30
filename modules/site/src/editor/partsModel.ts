import type { BlockNode, PageDocument } from '@qodalis/site-engine';
import { findBlock, replaceBlock } from './model';

/** Whether the block or a block inside it is of this type. */
export const holdsType = (block: BlockNode, type: string): boolean => block.type === type || !!block.children?.some(child => holdsType(child, type));

/**
 * The document of a saved block or a shared block made from the block `id` of a page: the block with what is inside it, as the only
 * top-level block. `null` when the block is not in the document.
 */
export function documentOfBlock(doc: PageDocument, id: string): PageDocument | null {
  const found = findBlock(doc, id);
  return found ? { version: 1, blocks: [found.block] } : null;
}

/** Why a block cannot become a shared block: a shared block holds no shared block (`shared_in_part`). */
export const sharedProblem = (doc: PageDocument, id: string): 'unknown_block' | 'holds_shared' | null => {
  const found = findBlock(doc, id);
  if (!found) return 'unknown_block';
  return holdsType(found.block, 'shared') ? 'holds_shared' : null;
};

/** The page's document with the block `id` replaced by a `shared` block that shows the part `partId`; the same document when the block is unknown. */
export function convertToSharedDoc(doc: PageDocument, id: string, partId: string): PageDocument {
  const found = findBlock(doc, id);
  if (!found) return doc;
  return replaceBlock(doc, id, { id, type: 'shared', settings: { part: partId } });
}
