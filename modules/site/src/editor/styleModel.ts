import type { BlockNode, StyleKeyDefinition } from '@qodalis/site-engine';
import type { Device } from './model';

/** The three style layers of a block: `base` applies at every width, `tablet` at 1024 px and below, `mobile` at 640 px and below (key by key, a narrower layer wins). */
export type Layer = 'base' | 'tablet' | 'mobile';
export const LAYERS: Layer[] = ['base', 'tablet', 'mobile'];
/** The cascade, widest first: a layer reads from the ones before it. */
const PARENT: Record<Layer, Layer | null> = { base: null, tablet: 'base', mobile: 'tablet' };

type Value = string | boolean;
type Sets = Partial<Record<Layer, Record<string, Value>>>;

/** The layer the device switch edits: desktop is `base`. */
export const layerOf = (device: Device): Layer => (device === 'desktop' ? 'base' : device);
/** The device a layer belongs to. */
export const deviceOf = (layer: Layer): Device => (layer === 'base' ? 'desktop' : layer);

const setsOf = (block: BlockNode): Sets => (block.style ?? {}) as Sets;

/** The value a layer holds itself (`null` and `''` are absent, as in the engine). */
export function ownValue(block: BlockNode, layer: Layer, key: string): Value | undefined {
  const value = setsOf(block)[layer]?.[key];
  return value === undefined || value === null || value === '' ? undefined : value;
}

export interface Effective {
  value: Value | undefined;
  /** The layer the value comes from (the layer itself when it has its own). */
  from: Layer | null;
  own: boolean;
}

/** What a layer shows for a key: its own value, else the nearest wider layer's (mobile falls back to tablet, tablet to base). */
export function effective(block: BlockNode, layer: Layer, key: string): Effective {
  for (let at: Layer | null = layer; at; at = PARENT[at]) {
    const value = ownValue(block, at, key);
    if (value !== undefined) return { value, from: at, own: at === layer };
  }
  return { value: undefined, from: null, own: false };
}

/** Whether a layer holds any key (the dot on the device button). */
export const hasOverrides = (block: BlockNode, layer: Layer): boolean => Object.keys(setsOf(block)[layer] ?? {}).some(key => ownValue(block, layer, key) !== undefined);
export const overridesOf = (block: BlockNode): Record<Device, boolean> => ({
  mobile: hasOverrides(block, 'mobile'),
  tablet: hasOverrides(block, 'tablet'),
  desktop: hasOverrides(block, 'base'),
});

/** `hideOn` as the engine's `normalizeDocument` writes it into `style` (a `hidden` the style sets wins); the block without `hideOn`. */
export function withoutLegacyHide(block: BlockNode): BlockNode {
  if (!block.hideOn) return block;
  const { hideOn, ...rest } = block;
  const list = hideOn ?? [];
  const desktop = list.includes('desktop');
  const tablet = list.includes('tablet');
  const mobile = list.includes('mobile');
  const sets: Sets = { ...setsOf(rest) };
  const put = (layer: Layer, hidden: boolean) => {
    if (sets[layer]?.hidden !== undefined) return;
    sets[layer] = { ...sets[layer], hidden };
  };
  if (desktop) put('base', true);
  if (tablet !== desktop) put('tablet', tablet);
  if (mobile !== tablet) put('mobile', mobile);
  return finish(rest, sets);
}

/** A block with these sets: empty layers and an empty `style` are removed. */
function finish(block: BlockNode, sets: Sets): BlockNode {
  const style: Sets = {};
  for (const layer of LAYERS) {
    const set = sets[layer];
    if (set && Object.keys(set).length > 0) style[layer] = set;
  }
  const { style: _old, ...rest } = block;
  void _old;
  return Object.keys(style).length > 0 ? { ...rest, style: style as BlockNode['style'] } : rest;
}

/** Sets (or, with `undefined`, removes) one key of one layer. Another key of the layer, and the other layers, stay as they are. */
export function setStyleValue(block: BlockNode, layer: Layer, key: string, value: Value | undefined): BlockNode {
  const clean = withoutLegacyHide(block);
  const sets = { ...setsOf(clean) };
  const set = { ...sets[layer] };
  if (value === undefined || value === null || value === '') delete set[key];
  else set[key] = value;
  sets[layer] = set;
  return finish(clean, sets);
}

/** The screens a block is hidden on: `hidden` after the cascade of every layer (desktop = base, tablet, mobile). */
export function hiddenDevices(block: BlockNode): Device[] {
  const clean = withoutLegacyHide(block);
  const out: Device[] = [];
  const on = (layer: Layer) => effective(clean, layer, 'hidden').value === true;
  if (on('mobile')) out.push('mobile');
  if (on('tablet')) out.push('tablet');
  if (on('base')) out.push('desktop');
  return out;
}

/**
 * Hides the block on exactly these screens. Every screen stays independent (as `hideOn` was): `hidden` is written the way the engine
 * moves `hideOn` into `style` (base for desktop, tablet and mobile only where they differ from the wider screen), the rest of the style stays.
 */
export function setHiddenDevices(block: BlockNode, devices: readonly Device[]): BlockNode {
  const clean = withoutLegacyHide(block);
  const sets: Sets = {};
  for (const layer of LAYERS) {
    const set = { ...setsOf(clean)[layer] };
    delete set.hidden;
    sets[layer] = set;
  }
  const desktop = devices.includes('desktop');
  const tablet = devices.includes('tablet');
  const mobile = devices.includes('mobile');
  if (desktop) sets.base!.hidden = true;
  if (tablet !== desktop) sets.tablet!.hidden = tablet;
  if (mobile !== tablet) sets.mobile!.hidden = mobile;
  return finish(clean, sets);
}

/** Presentation groups of the style keys, derived from their names (labels only: the controls are the catalogue's). */
export type Group = 'spacing' | 'size' | 'layout' | 'look' | 'visibility' | 'more';
export const GROUPS: Group[] = ['spacing', 'size', 'layout', 'look', 'visibility', 'more'];
const GROUP_OF: Array<[RegExp, Group]> = [
  [/^(padding|margin)|^gap$/, 'spacing'],
  [/^(width|minHeight)$/, 'size'],
  [/^align$/, 'layout'],
  [/^(background|backgroundImage|overlay|textColor|textSize|radius|border|borderColor|shadow)$/, 'look'],
  [/^hidden$/, 'visibility'],
];
export const groupOf = (key: string): Group => GROUP_OF.find(([pattern]) => pattern.test(key))?.[1] ?? 'more';

/** The keys of a block grouped for display, in the catalogue's order; a key the catalogue does not describe is left out. */
export function groupKeys(keys: readonly string[], known: Record<string, StyleKeyDefinition>): Array<{ group: Group; keys: string[] }> {
  const by = new Map<Group, string[]>();
  for (const key of keys) {
    if (!known[key]) continue;
    const group = groupOf(key);
    by.set(group, [...(by.get(group) ?? []), key]);
  }
  return GROUPS.filter(g => by.has(g)).map(group => ({ group, keys: by.get(group)! }));
}

/** The value a key has while nothing sets it: the catalogue's `default` when it names one, else the value called `default`, `none`, `md` or `0`; undefined when none of these exist. */
export function defaultValueOf(def: StyleKeyDefinition): string | undefined {
  const values = def.values ?? [];
  const named = (def as { default?: unknown }).default;
  if (typeof named === 'string' && values.includes(named)) return named;
  return ['default', 'none', 'md', '0'].find(v => values.includes(v));
}

/** A row of the Style tab: one key, or two related keys shown side by side (`paddingTop` and `paddingBottom`; presentation only, each is still its own key). */
export type StyleRow = { kind: 'single'; key: string } | { kind: 'pair'; prefix: string; keys: [string, string] };

/** Pairs the keys named `<prefix>Top` and `<prefix>Bottom` when both are in the list and both are enums; the pair takes the place of the first of them. */
export function pairRows(keys: readonly string[], known: Record<string, StyleKeyDefinition>): StyleRow[] {
  const rows: StyleRow[] = [];
  const paired = new Set<string>();
  for (const key of keys) {
    if (paired.has(key)) continue;
    const match = /^(.+)Top$/.exec(key);
    const bottom = match ? `${match[1]}Bottom` : null;
    if (match && bottom && keys.includes(bottom) && known[key]?.kind === 'enum' && known[bottom]?.kind === 'enum') {
      paired.add(bottom);
      rows.push({ kind: 'pair', prefix: match[1], keys: [key, bottom] });
    } else rows.push({ kind: 'single', key });
  }
  return rows;
}

/** The keys among `keys` that the layer holds itself. */
export const overriddenKeys = (block: BlockNode, layer: Layer, keys: readonly string[]): string[] => keys.filter(key => ownValue(block, layer, key) !== undefined);
