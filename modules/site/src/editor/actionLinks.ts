import type { BlockNode, PageDocument } from '@qodalis/site-engine';
import { countPlaceholderActions } from '../actionsView';

/** The action ids a value holds: a link `{ type: 'action', actionId }` anywhere in the settings (a list row's link included). */
export function actionIdsIn(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) for (const v of value) actionIdsIn(v, out);
  else if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if (o.type === 'action' && typeof o.actionId === 'string') out.push(o.actionId);
    else for (const v of Object.values(o)) actionIdsIn(v, out);
  }
  return out;
}

/** The blocks of a document that have an action (the canvas marks them with a lightning), by block id. */
export function actionBlocks(doc: PageDocument): Array<{ id: string; actionIds: string[] }> {
  const out: Array<{ id: string; actionIds: string[] }> = [];
  const walk = (blocks: readonly BlockNode[]) => {
    for (const b of blocks) {
      const ids = actionIdsIn(b.settings);
      if (ids.length > 0) out.push({ id: b.id, actionIds: ids });
      if (b.children) walk(b.children);
    }
  };
  walk(doc.blocks);
  return out;
}

/** The blocks of a document that have an action link naming no action yet, by block id. */
export function placeholderBlocks(doc: PageDocument): string[] {
  const out: string[] = [];
  const walk = (blocks: readonly BlockNode[]) => {
    for (const b of blocks) {
      if (countPlaceholderActions(b.settings) > 0) out.push(b.id);
      if (b.children) walk(b.children);
    }
  };
  walk(doc.blocks);
  return out;
}

/** The action ids of a block and of everything inside it (what deleting the block takes away). */
export function actionIdsOfBlock(block: BlockNode): string[] {
  return [...new Set([...actionIdsIn(block.settings), ...(block.children ?? []).flatMap(actionIdsOfBlock)])];
}
