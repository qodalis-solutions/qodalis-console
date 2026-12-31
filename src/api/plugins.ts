import { apiFetch } from './client';
import { readDeclarations, readDependencyFields } from './pluginDependencies';
import type { InstalledPluginDto, PluginsListResponse, PluginToggleResponse } from '../types';

export function getPlugins(): Promise<PluginsListResponse> {
  return apiFetch<PluginsListResponse>('/api/v1/qd/plugins');
}

export function togglePlugin(id: string): Promise<PluginToggleResponse> {
  return apiFetch<PluginToggleResponse>(`/api/v1/qd/plugins/${encodeURIComponent(id)}/toggle`, {
    method: 'POST',
  });
}

const DEPENDENCY_FIELDS = ['requires', 'optional', 'requiresCapability', 'provides', 'dependencies', 'dependents'] as const;

/**
 * The installed server plugin packages; null on servers that do not list them (older servers answer
 * "Plugin not found": they read `installed` as a plugin id).
 */
export async function getInstalledPlugins(): Promise<InstalledPluginDto[] | null> {
  try {
    const plugins = await apiFetch<unknown>('/api/v1/qd/plugins/installed');
    if (!Array.isArray(plugins)) return null;
    return plugins
      .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && typeof (p as { id?: unknown }).id === 'string')
      .map(p => {
        // The dependency fields read like every server's, the rest as sent
        const rest: Record<string, unknown> = { ...p };
        for (const field of DEPENDENCY_FIELDS) delete rest[field];
        const ids = Array.isArray(p.capabilities) ? p.capabilities.filter((c): c is string => typeof c === 'string' && c !== '') : [];
        if (ids.length > 0) rest.capabilities = ids; else delete rest.capabilities;
        return { ...rest, ...readDeclarations(p), ...readDependencyFields(p) } as unknown as InstalledPluginDto;
      });
  } catch (e) {
    if (e instanceof Error && /not found/i.test(e.message)) return null;
    throw e;
  }
}
