import type { BlockNode, PageDocument } from '@qodalis/site-engine';

/**
 * What changed between two versions of a page's document, as far as the preview is concerned:
 * `none` (equal), `one` (the content of exactly one block changed: settings, hide-on, style; `id` is that block),
 * `many` (the content of several blocks changed, the same blocks in the same places) and `structure` (blocks were added, removed,
 * moved or got another type, or the document itself has other changes).
 */
export type BlockDiff = { kind: 'none' } | { kind: 'one'; id: string } | { kind: 'many' } | { kind: 'structure' };

const ownJson = (block: BlockNode): string => JSON.stringify({ ...block, children: undefined });

/** Compares two documents (the editor's model never mutates one, so an unchanged subtree is the same object and is skipped). */
export function changedBlocks(prev: PageDocument, next: PageDocument): BlockDiff {
  if (prev === next) return { kind: 'none' };
  const { blocks: pb, ...prevRest } = prev;
  const { blocks: nb, ...nextRest } = next;
  if (JSON.stringify(prevRest) !== JSON.stringify(nextRest)) return { kind: 'structure' };

  const changed: string[] = [];
  let structural = false;
  const walk = (a: readonly BlockNode[], b: readonly BlockNode[]) => {
    if (structural || a === b) return;
    if (a.length !== b.length) {
      structural = true;
      return;
    }
    for (let i = 0; i < a.length && !structural; i++) {
      const x = a[i];
      const y = b[i];
      if (x === y) continue;
      if (x.id !== y.id || x.type !== y.type) {
        structural = true;
        return;
      }
      if (ownJson(x) !== ownJson(y)) changed.push(x.id);
      walk(x.children ?? [], y.children ?? []);
    }
  };
  walk(pb, nb);
  if (structural) return { kind: 'structure' };
  if (changed.length === 0) return { kind: 'none' };
  return changed.length === 1 ? { kind: 'one', id: changed[0] } : { kind: 'many' };
}
