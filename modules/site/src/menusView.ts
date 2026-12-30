import type { LinkValue, Menu, MenuItem, Site } from './api';
import { addressProblem } from './pickers/linkRules';

export const MAX_MENU_ITEMS = 50;
export const MAX_LABEL = 100;
export const MAX_NAME = 100;

/** A menu item while it is edited: a `key` for the list, and a link that may still be missing. One level of children only. */
export interface EditItem {
  key: string;
  label: string;
  link: LinkValue | null;
  newTab: boolean;
  children: EditItem[];
}

/** `[2]` the third top item, `[2, 0]` its first child. */
export type ItemPath = [number] | [number, number];

let sequence = 0;
export const newKey = () => `i${++sequence}`;

/** An empty item. */
export const blankItem = (): EditItem => ({ key: newKey(), label: '', link: null, newTab: false, children: [] });

/** The editor's items from the menu's. */
export function toEditItems(items: readonly MenuItem[]): EditItem[] {
  return items.map(item => ({
    key: newKey(),
    label: item.label,
    link: item.link,
    newTab: item.newTab === true,
    children: (item.children ?? []).map(child => ({ key: newKey(), label: child.label, link: child.link, newTab: child.newTab === true, children: [] })),
  }));
}

/** The menu's items from the editor's (labels trimmed, `newTab` and `children` only when set); items without a link are left out (validate first). */
export function toMenuItems(items: readonly EditItem[]): MenuItem[] {
  const one = (item: EditItem): MenuItem => ({ label: item.label.trim(), link: item.link as LinkValue, ...(item.newTab ? { newTab: true } : {}) });
  return items.map(item => ({ ...one(item), ...(item.children.length > 0 ? { children: item.children.map(one) } : {}) }));
}

/** Every item, children included. */
export const countItems = (items: readonly EditItem[]) => items.reduce((n, item) => n + 1 + item.children.length, 0);
export const canAdd = (items: readonly EditItem[]) => countItems(items) < MAX_MENU_ITEMS;

/** Appends an item at the end of the top level, or as the last child of the top item `parent`. No change at the 50-item limit. */
export function addItem(items: readonly EditItem[], parent?: number): EditItem[] {
  if (!canAdd(items)) return [...items];
  if (parent === undefined) return [...items, blankItem()];
  if (!items[parent]) return [...items];
  return items.map((item, i) => (i === parent ? { ...item, children: [...item.children, blankItem()] } : item));
}

const siblingsOf = (items: readonly EditItem[], path: ItemPath) => (path.length === 1 ? items : (items[path[0]]?.children ?? []));
const lastOf = (path: ItemPath) => path[path.length - 1];

/** Replaces the siblings of `path`'s list. */
function withSiblings(items: readonly EditItem[], path: ItemPath, next: EditItem[]): EditItem[] {
  return path.length === 1 ? next : items.map((item, i) => (i === path[0] ? { ...item, children: next } : item));
}

export function removeItem(items: readonly EditItem[], path: ItemPath): EditItem[] {
  const list = siblingsOf(items, path);
  if (!list[lastOf(path)]) return [...items];
  return withSiblings(items, path, list.filter((_, i) => i !== lastOf(path)));
}

export const canMoveUp = (items: readonly EditItem[], path: ItemPath) => lastOf(path) > 0 && !!siblingsOf(items, path)[lastOf(path)];
export const canMoveDown = (items: readonly EditItem[], path: ItemPath) => lastOf(path) < siblingsOf(items, path).length - 1;

function swap(items: readonly EditItem[], path: ItemPath, step: -1 | 1): EditItem[] {
  const list = [...siblingsOf(items, path)];
  const from = lastOf(path);
  const to = from + step;
  if (!list[from] || to < 0 || to >= list.length) return [...items];
  [list[from], list[to]] = [list[to], list[from]];
  return withSiblings(items, path, list);
}
/** Moves the item one place up among its siblings. */
export const moveUp = (items: readonly EditItem[], path: ItemPath) => swap(items, path, -1);
export const moveDown = (items: readonly EditItem[], path: ItemPath) => swap(items, path, 1);

/** A top item can become a child of the item above it when it has no children itself (one level only). */
export const canIndent = (items: readonly EditItem[], index: number) => index > 0 && !!items[index] && items[index].children.length === 0;

/** Makes the top item `index` the last child of the item above it. */
export function indent(items: readonly EditItem[], index: number): EditItem[] {
  if (!canIndent(items, index)) return [...items];
  const moved = items[index];
  return items.flatMap((item, i) => (i === index ? [] : i === index - 1 ? [{ ...item, children: [...item.children, moved] }] : [item]));
}

/** Makes a child a top item, right after its parent. */
export function outdent(items: readonly EditItem[], path: [number, number]): EditItem[] {
  const [parent, child] = path;
  const moved = items[parent]?.children[child];
  if (!moved) return [...items];
  return items.flatMap((item, i) => (i === parent ? [{ ...item, children: item.children.filter((_, j) => j !== child) }, moved] : [item]));
}

/** Drag and drop: moves the item `active` to the place of `over` when both are in the same list (a top item and a child never swap lists). */
export function reorder(items: readonly EditItem[], activeKey: string, overKey: string): EditItem[] {
  if (activeKey === overKey) return [...items];
  const sameList = (list: readonly EditItem[]) => list.some(i => i.key === activeKey) && list.some(i => i.key === overKey);
  const move = (list: readonly EditItem[]) => {
    const from = list.findIndex(i => i.key === activeKey);
    const to = list.findIndex(i => i.key === overKey);
    const next = [...list];
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
  };
  if (sameList(items)) return move(items);
  return items.map(item => (sameList(item.children) ? { ...item, children: move(item.children) } : item));
}

export type LabelProblem = 'required' | 'long';
export type LinkProblem = 'required' | 'page' | 'invalid' | 'long';
export interface ItemProblems {
  label?: LabelProblem;
  link?: LinkProblem;
}
export interface MenuProblems {
  name?: LabelProblem;
  items: Record<string, ItemProblems>;
  tooMany: boolean;
  /** Nothing to save: no problem and at least... (an empty menu is valid). */
  valid: boolean;
}

export function labelProblem(label: string, max = MAX_LABEL): LabelProblem | null {
  const text = label.trim();
  if (text === '') return 'required';
  return [...text].length > max ? 'long' : null;
}

export function linkProblem(link: LinkValue | null): LinkProblem | null {
  if (!link) return 'required';
  if (link.type === 'page') return link.pageId ? null : 'page';
  // A button that starts a flow: left as it is (menus do not offer it)
  if (link.type === 'action') return null;
  const problem = addressProblem(link.url);
  return problem === 'empty' ? 'required' : problem;
}

/** Everything that stops a save: the name (1 to 100), each item's label (1 to 100) and link, and more than 50 items. */
export function validateMenu(name: string, items: readonly EditItem[]): MenuProblems {
  const out: Record<string, ItemProblems> = {};
  const check = (item: EditItem) => {
    const label = labelProblem(item.label);
    const link = linkProblem(item.link);
    if (label || link) out[item.key] = { ...(label ? { label } : {}), ...(link ? { link } : {}) };
  };
  for (const item of items) {
    check(item);
    item.children.forEach(check);
  }
  const nameProblem = labelProblem(name, MAX_NAME);
  const tooMany = countItems(items) > MAX_MENU_ITEMS;
  return { ...(nameProblem ? { name: nameProblem } : {}), items: out, tooMany, valid: !nameProblem && !tooMany && Object.keys(out).length === 0 };
}

/** Which of the site's two menu slots the menu fills. */
export function menuUse(site: Pick<Site, 'headerMenuId' | 'footerMenuId'>, menu: Pick<Menu, 'id'>): Array<'header' | 'footer'> {
  return [...(site.headerMenuId === menu.id ? (['header'] as const) : []), ...(site.footerMenuId === menu.id ? (['footer'] as const) : [])];
}

/** A short name for an item in button labels: its label, else its place (`item 2`, `item 2.1`). */
export function itemName(item: EditItem, path: ItemPath, fallback: (place: string) => string): string {
  return item.label.trim() || fallback(path.map(n => n + 1).join('.'));
}
