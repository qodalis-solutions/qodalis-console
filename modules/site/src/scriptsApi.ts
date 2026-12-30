import type { ExtensionApi } from '@qodalis/console-kit';
import { siteScriptPresets, type SiteScriptPreset } from '@qodalis/site-engine';
import { API } from './api';

/**
 * The presets of "Site scripts" (Google Analytics, Plausible, ...): the server's list (`GET /script-presets`) when it has the route, else the engine's catalogue the Console carries.
 * The one place that decides, so a server that does not know the route (an older one) still lets the owner pick a preset.
 */
export async function getScriptPresets(api: ExtensionApi): Promise<SiteScriptPreset[]> {
  try {
    const answer = await api.get<SiteScriptPreset[] | { items: SiteScriptPreset[] }>(`${API}/script-presets`);
    const list = Array.isArray(answer) ? answer : answer?.items;
    if (Array.isArray(list) && list.length > 0) return list;
  } catch {
    // an older server has no such route: the engine's presets are the same list
  }
  return siteScriptPresets;
}
