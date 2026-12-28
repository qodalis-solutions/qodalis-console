import type { ConfigEntry } from '../../types';

/** A run of entries under one sub-heading (`group`); the first run has no heading when the entries before it have none. */
export interface EntryGroup<T extends ConfigEntry = ConfigEntry> {
  group: string | null;
  entries: T[];
}

/**
 * The order a section shows its entries in: by `group` (groups in the order they first appear, entries without a group
 * first), required settings before the others within a group, otherwise as the server sent them. Advanced entries are
 * kept apart, in the same order.
 */
export function layoutEntries<T extends ConfigEntry>(entries: readonly T[]): { main: T[]; advanced: T[] } {
  const place = (list: readonly T[]): T[] => {
    const groups: Array<{ group: string; items: T[] }> = [];
    const loose: T[] = [];
    for (const entry of list) {
      if (!entry.group) loose.push(entry);
      else {
        let found = groups.find(g => g.group === entry.group);
        if (!found) groups.push(found = { group: entry.group, items: [] });
        found.items.push(entry);
      }
    }
    const required = (items: T[]) => [...items.filter(e => e.required), ...items.filter(e => !e.required)];
    return [...required(loose), ...groups.flatMap(g => required(g.items))];
  };
  return { main: place(entries.filter(e => !e.advanced)), advanced: place(entries.filter(e => e.advanced)) };
}

/** Splits an ordered list into runs of the same `group` (for the sub-headings). */
export function groupRuns<T extends ConfigEntry>(entries: readonly T[]): EntryGroup<T>[] {
  const runs: EntryGroup<T>[] = [];
  for (const entry of entries) {
    const group = entry.group ?? null;
    const last = runs[runs.length - 1];
    if (last && last.group === group) last.entries.push(entry);
    else runs.push({ group, entries: [entry] });
  }
  return runs;
}
