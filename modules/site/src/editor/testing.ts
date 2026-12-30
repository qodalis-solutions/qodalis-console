import type { BlockNode, PageDocument } from '@qodalis/site-engine';

/** Test helpers: blocks with given ids and a deep freeze, so a mutation of the input throws. */
export const leaf = (id: string, type = 'richText', settings: Record<string, unknown> = {}): BlockNode => ({ id, type, settings });
export const box = (id: string, type: 'section' | 'columns', children: BlockNode[] = []): BlockNode => ({ id, type, settings: {}, children });
export const docOf = (...blocks: BlockNode[]): PageDocument => ({ version: 1, blocks });

export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}
