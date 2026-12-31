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

/** Switches a pack off or on (`site:admin`): the one place that knows the routes. A switched-off pack's blocks become placeholders. */
export const setBlockPackDisabled = (api: ExtensionApi, id: string, disabled: boolean) => api.post<BlockPackItem>(`${API}/block-packs/${enc(id)}/${disabled ? 'disable' : 'enable'}`, {});

/** The ids of the packs switched off (their blocks are greyed in the picker). */
export const disabledPackIds = (packs: readonly BlockPackItem[]): ReadonlySet<string> => new Set(packs.filter(p => p.disabled === true).map(p => p.id));

/** The ids of the packs whose blocks run scripts, for the canvas's note. */
export const scriptPackIds = (packs: readonly BlockPackItem[]): ReadonlySet<string> => new Set(packs.filter(runsScripts).map(p => p.id));
