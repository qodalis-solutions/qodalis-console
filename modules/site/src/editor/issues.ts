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
const BLOCK_PREFIX = /^blocks\[\d+\](?:\.children\[\d+\])*\./;

/** The codes of the dynamic-data checks: their texts are the editor's own (`site.issue.<code>`), the engine's English is the fallback. */
export const DATA_CODES = ['unknown_collection', 'unknown_field', 'multiple_paged_lists', 'item_block_outside_item_page', 'not_an_item_collection'] as const;

/** Words an error for the person: a translated text for the dynamic-data codes, the engine's message for the others. */
export type IssueText = (error: ValidationError) => string;

/** The text of an error (`translate` is the page's `t`). `not_an_item_collection` has two meanings: the list's item page, or the page's own collection. */
export function issueText(translate: (key: string) => string): IssueText {
  return error => {
    if (!(DATA_CODES as readonly string[]).includes(error.code)) return error.message;
    const key = error.code === 'not_an_item_collection' && error.path === 'itemCollection' ? 'site.issue.not_an_item_collection.page' : `site.issue.${error.code}`;
    const text = translate(key);
    return text === key ? error.message : text;
  };
}

/** The messages of one block's settings by settings path (`title`, `items[1].title`, `link.url`); the first error of a field wins. */
export function fieldErrors(errors: ValidationError[], blockId: string, text: IssueText = e => e.message): Map<string, string> {
  const map = new Map<string, string>();
  for (const error of errors) {
    if (error.blockId !== blockId) continue;
    const match = SETTINGS_PREFIX.exec(error.path);
    if (!match) continue;
    const path = error.path.slice(match[0].length);
    if (!map.has(path)) map.set(path, text(error));
  }
  return map;
}

const STYLE_PATH = /^blocks\[\d+\](?:\.children\[\d+\])*\.style(?:\.|$)/;

/** The messages of one block's `style` by the path below it (`base.paddingTop`, `tablet`; `''` for the style itself); the first error of a path wins. */
export function styleErrors(errors: ValidationError[], blockId: string, text: IssueText = e => e.message): Map<string, string> {
  const map = new Map<string, string>();
  for (const error of errors) {
    if (error.blockId !== blockId || !STYLE_PATH.test(error.path)) continue;
    const path = error.path.replace(/^.*?\.style\.?/, '');
    if (!map.has(path)) map.set(path, text(error));
  }
  return map;
}

/** The messages of the block itself (`blocks[0].type`, ...), not of one of its settings. */
export function blockIssues(errors: ValidationError[], blockId: string, text: IssueText = e => e.message): string[] {
  const list: string[] = [];
  for (const error of errors) {
    if (error.blockId !== blockId || SETTINGS_PREFIX.test(error.path) || !BLOCK_PREFIX.test(error.path) || STYLE_PATH.test(error.path)) continue;
    const message = text(error);
    if (!list.includes(message)) list.push(message);
  }
  return list;
}

/** The messages of the page's own collection (`itemCollection`), which the document errors carry without a block. */
export function pageIssues(errors: ValidationError[], text: IssueText = e => e.message): string[] {
  return errors.filter(e => e.path === 'itemCollection').map(text);
}

/** The ids of the blocks that have an error. */
export function blockIdsWithErrors(errors: ValidationError[]): Set<string> {
  const ids = new Set<string>();
  for (const error of errors) if (error.blockId) ids.add(error.blockId);
  return ids;
}
