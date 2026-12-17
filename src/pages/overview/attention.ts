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

/** True for an absolute http(s) URL, as the server's attention `path` may be (no other scheme is ever a link). */
export const isExternalPath = (path: string) => /^https?:\/\/[^\s]/i.test(path);

/** True for a Console path: starts with one `/` (a `//host` or `/\\host` path would leave the Console). */
export const isConsolePath = (path: string) => path.startsWith('/') && !/^\/[/\\]/.test(path);

/** The time of an ISO 8601 text, -Infinity when absent or not a date (untimed items go last). */
const timeOf = (time?: string) => {
  const t = time ? Date.parse(time) : NaN;
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
};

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
        // A path that is neither a Console path nor an http(s) URL is not a link
        href: item.path && (external || isConsolePath(item.path)) ? item.path : undefined,
        external,
        origin: item.source,
      };
    }),
  ];
  // The servers write times in different ISO 8601 forms (`Z`, `+00:00`, 3 or 7 decimals): compare instants, not text
  return rows.sort((a, b) => (a.level === b.level ? timeOf(b.time) - timeOf(a.time) || 0 : a.level === 'error' ? -1 : 1));
}
