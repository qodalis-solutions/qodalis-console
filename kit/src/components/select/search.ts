import type { SelectGroup, SelectItem, SelectOption } from './types';

const MARKS = /\p{M}/gu;

/** Lower case, without accents: what search compares. */
export function fold(text: string): string {
  return text.normalize('NFD').replace(MARKS, '').toLowerCase();
}

export function isGroup<V extends string>(item: SelectItem<V>): item is SelectGroup<V> {
  return 'options' in item;
}

/** An option with its search text (folded once per `options` change) and the group it is in (-1: none). */
export interface Entry<V extends string> {
  option: SelectOption<V>;
  hay: string;
  gid: number;
  group?: string;
}

export function buildEntries<V extends string>(items: readonly SelectItem<V>[]): Entry<V>[] {
  const out: Entry<V>[] = [];
  const add = (option: SelectOption<V>, gid: number, group?: string) =>
    out.push({ option, gid, group, hay: fold(`${option.label}\n${option.description ?? ''}\n${option.value}\n${option.keywords ?? ''}`) });
  items.forEach((item, i) => {
    if (isGroup(item)) item.options.forEach(o => add(o, i, item.label));
    else add(item, -1);
  });
  return out;
}

/** The entries matching the folded query (all of them for an empty one). */
export function filterEntries<V extends string>(entries: Entry<V>[], folded: string): Entry<V>[] {
  return folded ? entries.filter(e => e.hay.includes(folded)) : entries;
}

/** Where the folded query occurs in `text` (accents and case ignored), as indices into `text`; null when it does not. */
export function matchRange(text: string, folded: string): [number, number] | null {
  if (!folded) return null;
  let norm = '';
  const map: number[] = [];
  for (let i = 0; i < text.length;) {
    const ch = String.fromCodePoint(text.codePointAt(i) as number);
    const n = fold(ch);
    for (let k = 0; k < n.length; k++) map.push(i);
    norm += n;
    i += ch.length;
  }
  const at = norm.indexOf(folded);
  if (at < 0) return null;
  const endNorm = at + folded.length;
  return [map[at], endNorm < map.length ? map[endNorm] : text.length];
}
