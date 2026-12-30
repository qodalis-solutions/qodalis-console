import type { AnyField } from './fieldValue';

/** What a block form knows about the page that holds the block. */
export interface PageInfo {
  /** The page's id (an item page for a list is created under it). */
  id?: string;
  kind: 'page' | 'item';
  /** `<source>/<collection>` of an item page, else null. */
  itemCollection: string | null;
}
export const ORDINARY_PAGE: PageInfo = { kind: 'page', itemCollection: null };

/** What the dynamic-data fields of a block read besides their own value: the block's settings and the page. */
export interface FieldEnv {
  blockType: string;
  /** The settings of the block (the siblings of a top-level field and the PARENT settings of a list row's field). */
  settings: Readonly<Record<string, unknown>>;
  /** The catalogue's fields of the block (a sibling's default counts for `requiredWhen`). */
  fields: readonly AnyField[];
  page: PageInfo;
}

/** The data-list's link to an item page is the one link field that is limited to the item pages of the list's collection. */
export const isItemPageField = (blockType: string, name: string): boolean => blockType === 'data-list' && name === 'itemPage';

/** Whether the field (or a list row's field) reads the block's settings, so its form must be given a `FieldEnv`. */
export function needsEnv(field: AnyField, blockType: string): boolean {
  if (field.type === 'datafield' || field.requiredWhen) return true;
  if (field.type === 'link' && (isItemPageField(blockType, field.name) || field.name === 'rowAction')) return true;
  return field.type === 'list' && (field.itemFields ?? []).some(f => needsEnv(f as AnyField, blockType));
}

const empty = (v: unknown) => v === undefined || v === null || v === '';

/**
 * Whether the field must be filled in: `required`, or `requiredWhen` (the sibling select has one of the values; the select's
 * default counts when it is absent). The engine looks the sibling up in the block's settings, also for a list row's field.
 */
export function isRequiredIn(field: AnyField, env: FieldEnv | undefined): boolean {
  if (field.required) return true;
  const when = field.requiredWhen;
  if (!when || !env) return false;
  let value = env.settings[when.field];
  if (empty(value)) value = env.fields.find(f => f.name === when.field)?.default;
  return typeof value === 'string' && when.values.includes(value);
}

/** The collection a `datafield` reads: the one named by its `collectionFrom` sibling (the block's settings), else the item page's. */
export function collectionOf(field: AnyField, env: FieldEnv | undefined): string | null {
  if (!env) return null;
  if (field.collectionFrom) {
    const value = env.settings[field.collectionFrom];
    return typeof value === 'string' && value !== '' ? value : null;
  }
  return env.page.kind === 'item' ? env.page.itemCollection : null;
}

/** The collection of the data-list that holds an `itemPage` link. */
export function listCollection(env: FieldEnv): string | null {
  const value = env.settings.collection;
  return typeof value === 'string' && value !== '' ? value : null;
}

export const EMPTINESS_OPS = ['empty', 'notEmpty'];

/** A filter's `value` has no meaning for the operators `empty` and `notEmpty`: the row does not show it. */
export function rowFieldHidden(blockType: string, listName: string, fieldName: string, row: Readonly<Record<string, unknown>>): boolean {
  return blockType === 'data-list' && listName === 'filters' && fieldName === 'value' && typeof row.op === 'string' && EMPTINESS_OPS.includes(row.op);
}

const INSERTABLE = new Set(['string', 'text', 'markdown']);

/** Whether `{{field}}` tokens exist in this setting (prose: not an address, not `tokens: false`, not the anchor). */
export function takesTokens(field: AnyField): boolean {
  return INSERTABLE.has(field.type) && field.tokens !== false && field.name !== 'anchor';
}
