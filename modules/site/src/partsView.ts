import { isChromeKind, PART_KINDS, PART_NAME_MAX, type Page, type PageSummary, type PartKind, type Site } from './api';
import type { Abilities } from './siteView';

/** The Design area's views: one per kind of part (`?view=`), in the order of the segmented control. */
export const DESIGN_VIEWS = PART_KINDS;
export const DEFAULT_VIEW: PartKind = 'header';
export const viewOf = (raw: string | null): PartKind => (DESIGN_VIEWS.find(v => v === raw) ?? DEFAULT_VIEW);

/** Why a part action is not available: the viewer cannot edit at all (`edit`), or the kind is the site's design and needs `site:design` (`design`). */
export type PartDenied = 'edit' | 'design' | null;

/** Who may create, update, duplicate and delete a part of this kind (`site:edit`; header and footer also `site:design`). */
export function partDenied(can: Pick<Abilities, 'edit' | 'design'>, kind: PartKind): PartDenied {
  if (!can.edit) return 'edit';
  return isChromeKind(kind) && !can.design ? 'design' : null;
}

/** The site field a kind can be the default of (`header` and `footer`), else null. */
export const siteFieldOf = (kind: PartKind): 'header' | 'footer' | null => (isChromeKind(kind) ? kind : null);

/** Whether the part is the site's default header or footer. */
export const isSiteDefault = (site: Pick<Site, 'header' | 'footer'>, part: { id: string; kind: PartKind }): boolean => {
  const field = siteFieldOf(part.kind);
  return field !== null && site[field] === part.id;
};

const points = (text: string) => [...text].length;

/** A part's name: trimmed, 1 to 100 code points. `required` | `too_long` | null. */
export function nameProblem(name: string): 'required' | 'too_long' | null {
  const trimmed = name.trim();
  if (!trimmed) return 'required';
  return points(trimmed) > PART_NAME_MAX ? 'too_long' : null;
}

/** The key two names are the same by: trimmed, NFC, lower-cased (the server's `nameKey`). */
export const nameKey = (name: string): string => name.trim().normalize('NFC').toLowerCase();

/** The name of a copy: `<name> (copy)`, `(copy 2)`, ... the first that is free; the base is cut by code points so the whole name has at most 100. */
export function copyName(name: string, taken: Iterable<string>): string {
  const keys = new Set([...taken].map(nameKey));
  const base = [...name.trim().normalize('NFC')];
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? ' (copy)' : ` (copy ${n})`;
    const room = PART_NAME_MAX - points(suffix);
    const candidate = `${base.slice(0, room).join('')}${suffix}`;
    if (!keys.has(nameKey(candidate))) return candidate;
  }
}

/** The text of a page's header or footer choice: `default`, `none` or a part id. */
export type ChromeChoice = string;
export const CHROME_DEFAULT = 'default';
export const CHROME_NONE = 'none';

/** The choice of a page's `header`/`footer` field (an old server may omit it: `default`). */
export const chromeOf = (page: Partial<Pick<Page | PageSummary, 'header' | 'footer'>>, field: 'header' | 'footer'): ChromeChoice => page[field] || CHROME_DEFAULT;

/** Whether `choice` is neither `default`, `none` nor the id of a loaded part (a part that is gone). */
export const isMissingPart = (choice: ChromeChoice, parts: ReadonlyArray<{ id: string }>): boolean =>
  choice !== CHROME_DEFAULT && choice !== CHROME_NONE && !parts.some(p => p.id === choice);

/** How many places a usage names (pages + parts + site fields). */
export const usageTotal = (usage: { pages: unknown[]; parts?: unknown[]; siteFields: unknown[] }): number => usage.pages.length + (usage.parts?.length ?? 0) + usage.siteFields.length;
