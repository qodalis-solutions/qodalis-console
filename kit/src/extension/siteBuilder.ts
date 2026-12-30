import { useEffect, useState, type ComponentType } from 'react';

/** A setting of a block the generic inspector draws (the site builder's field types: `string`, `text`, `markdown`, `number`, `boolean`, `select`, `media`, `link`, `anchorRef`, ...). */
export interface SiteBuilderField {
  name: string;
  label: string;
  type: string;
  required?: boolean;
  maxLength?: number;
  min?: number;
  max?: number;
  /** `select`. */
  options?: Array<{ value: string; label: string }>;
  default?: unknown;
}

/** What a custom inspector gets: the block's settings and a way to change some of them (`undefined` removes a setting). */
export interface SiteBuilderInspectorProps {
  siteId: string;
  blockType: string;
  settings: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  disabled?: boolean;
}

/** A block another plugin's Console module adds to the site builder. */
export interface SiteBuilderBlock {
  /** The block type: `<plugin id>:<name>`, the one the plugin's block pack has on the server. */
  type: string;
  label: string;
  /** An icon name of the builder's set (the generic block icon when unknown). */
  icon?: string;
  /** The heading of the block inside its pack's group. */
  group?: string;
  description?: string;
  /** The settings the generic inspector draws (the server's pack definition wins when it has fields). */
  fields?: SiteBuilderField[];
  /** A component that replaces the generic inspector for this block. */
  Inspector?: ComponentType<SiteBuilderInspectorProps>;
  /** The settings a new block starts with. */
  defaults?: Record<string, unknown>;
  /** The block runs a script on the published site (the builder says it does not run while editing). */
  script?: boolean;
}

export interface SiteBuilderExtension {
  /** The id of the plugin whose block pack these blocks belong to; the blocks are offered only when the server's catalogue has the pack. */
  pack: string;
  /** The pack's name in the block picker (default: the id). */
  name?: string;
  blocks: SiteBuilderBlock[];
}

/**
 * The registry lives on `globalThis`: every Console module is its own bundle with its own copy of this file, and the site module has to see what the others register.
 */
const KEY = Symbol.for('qodalis.console.siteBuilderExtensions');
interface Registry {
  list: SiteBuilderExtension[];
  listeners: Set<() => void>;
}
const registry = (): Registry => {
  const g = globalThis as unknown as Record<symbol, Registry | undefined>;
  return (g[KEY] ??= { list: [], listeners: new Set() });
};

/**
 * Lets another plugin's Console module add blocks to the site builder: they appear in the block picker under the pack's name and are edited with the generic inspector
 * unless a block gives an `Inspector`. A block is offered only on a site whose server has the pack. Registering a pack again replaces it; the returned function removes it.
 */
export function registerSiteBuilderExtension(extension: SiteBuilderExtension): () => void {
  const r = registry();
  r.list = [...r.list.filter(e => e.pack !== extension.pack), extension];
  r.listeners.forEach(l => l());
  return () => {
    if (!r.list.includes(extension)) return;
    r.list = r.list.filter(e => e !== extension);
    r.listeners.forEach(l => l());
  };
}

/** The registered extensions, in the order they were registered. */
export const getSiteBuilderExtensions = (): readonly SiteBuilderExtension[] => registry().list;

/** The registered extensions, current: the component renders again when one is registered or removed. */
export function useSiteBuilderExtensions(): readonly SiteBuilderExtension[] {
  const [list, setList] = useState(getSiteBuilderExtensions);
  useEffect(() => {
    const r = registry();
    const on = () => setList(r.list);
    r.listeners.add(on);
    on();
    return () => void r.listeners.delete(on);
  }, []);
  return list;
}
