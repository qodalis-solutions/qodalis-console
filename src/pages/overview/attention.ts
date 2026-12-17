import type { ConsoleExtensionInfo } from '@qodalis/console-kit';
import type { ServerAttentionItem } from '../../types';
import type { ModuleAttentionItem } from './OverviewExtensions';

/** An item of "Needs attention": a module's or the server's. */
export interface AttentionRow {
  key: string;
  level: 'error' | 'warning';
  title: string;
  detail?: string;
  count?: number;
  time?: string;
  /** A Console path (opened in the app) or an absolute URL (opened in a new tab). */
  href?: string;
  external: boolean;
  /** The module's title (modules' items) or the server contributor's name. */
  origin: string;
  module?: ConsoleExtensionInfo;
}

/** The server contributor whose failing-jobs items replace the jobs module's own. */
export const JOBS_SOURCE = 'jobs';
/** The id of the jobs module. */
export const JOBS_MODULE = 'jobs';

/** True for an absolute URL (`https://…`), as the server's attention `path` may be. */
export const isExternalPath = (path: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(path);

/**
 * The modules' items and the server's merged: errors first, then newest first. When the server reports items of the
 * `jobs` source the jobs module's item is dropped (both list the same failing jobs).
 */
export function mergeAttention(
  moduleItems: readonly ModuleAttentionItem[],
  serverItems: readonly ServerAttentionItem[] | null,
  moduleTitle: (extension: ConsoleExtensionInfo) => string,
  extensionPath: (id: string) => string,
): AttentionRow[] {
  const server = serverItems ?? [];
  const serverHasJobs = server.some(item => item.source === JOBS_SOURCE);
  const rows: AttentionRow[] = [
    ...moduleItems
      .filter(item => !(serverHasJobs && item.extension.id === JOBS_MODULE))
      .map<AttentionRow>(item => ({
        key: `m:${item.extension.id}:${item.id}`,
        level: item.level,
        title: item.title,
        detail: item.detail,
        time: item.time,
        href: `${extensionPath(item.extension.id)}${item.path ?? ''}`,
        external: false,
        origin: moduleTitle(item.extension),
        module: item.extension,
      })),
    ...server.map<AttentionRow>(item => {
      const external = !!item.path && isExternalPath(item.path);
      return {
        key: `s:${item.source}:${item.id}`,
        level: item.level,
        title: item.title,
        detail: item.detail ?? undefined,
        count: item.count ?? undefined,
        time: item.time ?? undefined,
        // A path that is neither a Console path nor a URL is not a link
        href: item.path && (external || item.path.startsWith('/')) ? item.path : undefined,
        external,
        origin: item.source,
      };
    }),
  ];
  return rows.sort((a, b) => (a.level === b.level ? (b.time ?? '').localeCompare(a.time ?? '') : a.level === 'error' ? -1 : 1));
}
