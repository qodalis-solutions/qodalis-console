import type { ComponentType } from 'react';
import type { BlockDefinition, Catalog, Field } from '@qodalis/site-engine';
import type { SiteBuilderExtension, SiteBuilderInspectorProps } from '@qodalis/console-kit';

export interface BuilderExtras {
  /** The catalogue with the registered blocks' labels, icons, groups and defaults applied. */
  catalog: Catalog;
  /** The custom inspectors by block type. */
  inspectors: ReadonlyMap<string, ComponentType<SiteBuilderInspectorProps>>;
  /** The pack names for the block picker, by pack id (only the registered ones). */
  packNames: Readonly<Record<string, string>>;
}

/**
 * Applies what other plugins' Console modules registered (`registerSiteBuilderExtension`) to the catalogue the server gave for the site. A registered block is offered only
 * when the server's catalogue has it from the same pack (the pack is installed there): a block of a pack the server does not have is left out, and registering a block does not
 * make one up. The registration decides the label, icon, description, group, the settings it starts with and whether it runs a script; the settings of the block are the server's
 * (the registration's `fields` only fill in when the server's definition has none).
 */
export function applyBuilderExtensions(catalog: Catalog, extensions: readonly SiteBuilderExtension[]): BuilderExtras {
  const inspectors = new Map<string, ComponentType<SiteBuilderInspectorProps>>();
  const packNames: Record<string, string> = {};
  if (extensions.length === 0) return { catalog, inspectors, packNames };
  const patched = new Map<string, BlockDefinition>();
  for (const ext of extensions) {
    for (const block of ext.blocks) {
      const def = catalog.blocks.find(b => b.type === block.type && b.source?.kind === 'pack' && b.source.id === ext.pack);
      if (!def) continue;
      packNames[ext.pack] = ext.name ?? ext.pack;
      const own: Field[] = def.fields.length > 0 ? def.fields : ((block.fields ?? []) as unknown as Field[]);
      const fields = block.defaults ? own.map(f => (Object.prototype.hasOwnProperty.call(block.defaults, f.name) ? { ...f, default: block.defaults![f.name] } : f)) : own;
      const next: BlockDefinition & { script?: boolean } = { ...def, title: block.label, fields, ...(block.icon ? { icon: block.icon } : {}), ...(block.description ? { description: block.description } : {}), ...(block.group ? { group: block.group } : {}) };
      if (block.script) next.script = true;
      patched.set(def.type, next);
      if (block.Inspector) inspectors.set(block.type, block.Inspector);
    }
  }
  if (patched.size === 0) return { catalog, inspectors, packNames };
  return { catalog: { ...catalog, blocks: catalog.blocks.map(b => patched.get(b.type) ?? b) }, inspectors, packNames };
}
