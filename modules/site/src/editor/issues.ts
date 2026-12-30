import type { ValidationError } from '@qodalis/site-engine';

/** The errors of each block (errors without a block id under ''). */
export function groupByBlock(errors: ValidationError[]): Map<string, ValidationError[]> {
  const map = new Map<string, ValidationError[]>();
  for (const error of errors) {
    const key = error.blockId ?? '';
    const list = map.get(key);
    if (list) list.push(error);
    else map.set(key, [error]);
  }
  return map;
}

const SETTINGS_PREFIX = /^blocks\[\d+\](?:\.children\[\d+\])*\.settings\./;

/** The messages of one block's settings by settings path (`title`, `items[1].title`, `link.url`); the first error of a field wins. */
export function fieldErrors(errors: ValidationError[], blockId: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const error of errors) {
    if (error.blockId !== blockId) continue;
    const match = SETTINGS_PREFIX.exec(error.path);
    if (!match) continue;
    const path = error.path.slice(match[0].length);
    if (!map.has(path)) map.set(path, error.message);
  }
  return map;
}

/** The ids of the blocks that have an error. */
export function blockIdsWithErrors(errors: ValidationError[]): Set<string> {
  const ids = new Set<string>();
  for (const error of errors) if (error.blockId) ids.add(error.blockId);
  return ids;
}
