/** The message of a setting: its own, else the first of a part of it (`itemPage.pageId` under `itemPage`). */
export function messageOf(errors: ReadonlyMap<string, string> | undefined, name: string): string | undefined {
  if (!errors) return undefined;
  const own = errors.get(name);
  if (own !== undefined) return own;
  for (const [path, message] of errors) if (path.startsWith(`${name}.`)) return message;
  return undefined;
}

/** The fields that belong to the Advanced tab, not to the content: the block's anchor. */
export const isAdvancedField = (field: { type: string }) => field.type === 'anchor';

