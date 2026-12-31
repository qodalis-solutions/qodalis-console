import type { ExtensionApi } from '@qodalis/console-kit';
import { API, enc, qs, type Paged } from './api';

/** A block pack: blocks another plugin gives the site builder (`GET /block-packs`). */
export interface BlockPackItem {
  id: string;
  name: string;
  /** The plugin that brought it. */
  plugin: string;
  blocks: Array<{ type: string; name: string; description?: string; needsStorage?: boolean }>;
  /** The scripts the pack's blocks run on the live page (a count, a list, or a flag). */
  scripts?: number | boolean | unknown[];
  publicRoutes?: string[];
  registeredAt?: string;
  warnings?: string[];
  /** Present when the server lets a pack be switched off for the site: whether it is off. */
  disabled?: boolean;
}

export const getBlockPacks = (api: ExtensionApi, q: { page?: number; size?: number } = {}) => api.get<Paged<BlockPackItem>>(`${API}/block-packs${qs({ page: q.page, size: q.size })}`);

/** Whether the pack's blocks run a script for visitors. */
export const runsScripts = (pack: Pick<BlockPackItem, 'scripts'>): boolean => (Array.isArray(pack.scripts) ? pack.scripts.length > 0 : typeof pack.scripts === 'number' ? pack.scripts > 0 : pack.scripts === true);

/** Switches a pack off or on (the server's `blockPacks.disabled`, when it offers it): the one place that knows the route. */
export const setBlockPackDisabled = (api: ExtensionApi, id: string, disabled: boolean) => api.put<BlockPackItem>(`${API}/block-packs/${enc(id)}/disabled`, { disabled });

/** The ids of the packs whose blocks run scripts, for the canvas's note. */
export const scriptPackIds = (packs: readonly BlockPackItem[]): ReadonlySet<string> => new Set(packs.filter(runsScripts).map(p => p.id));
