import { useCallback, useEffect } from 'react';
import { NOTIFICATION_CHANGED_EVENT } from '../../api/notifications';
import { useOptionalWebSocket } from '../../context/WebSocketContext';
import { useI18n, type MessageKey } from '../../i18n';
import type {
  InstalledPluginDto, PluginDependencyKind, PluginDependencyStatus, ServerPluginPlan, ServerPluginPlanAction, ServerPluginPlanConflict,
} from '../../types';
import { packagePluginKey, pluginKey } from './pluginMatch';
import { pluginPath } from './pluginPath';

export type BadgeVariant = 'success' | 'warning' | 'error' | 'neutral' | 'info';

/** A dependency's status as a badge: met green, waiting amber, broken red, only declared grey. */
export const DEPENDENCY_STATUS: Record<PluginDependencyStatus, { key: MessageKey; variant: BadgeVariant }> = {
  ok: { key: 'dependencies.statusOk', variant: 'success' },
  missing: { key: 'dependencies.statusMissing', variant: 'error' },
  incompatible: { key: 'dependencies.statusIncompatible', variant: 'error' },
  'not-loaded': { key: 'dependencies.statusNotLoaded', variant: 'warning' },
  cycle: { key: 'dependencies.statusCycle', variant: 'error' },
  invalid: { key: 'dependencies.statusInvalid', variant: 'error' },
};

/**
 * An optional dependency that is not there is not a problem: "Not installed", neutral. Every other status as it is
 * (red stays for the hard dependencies).
 */
export function dependencyLook(kind: PluginDependencyKind | undefined, status: PluginDependencyStatus): { key: MessageKey; variant: BadgeVariant } {
  if (kind === 'optional' && (status === 'missing' || status === 'not-loaded')) return { key: 'dependencies.statusNotInstalled', variant: 'neutral' };
  return DEPENDENCY_STATUS[status];
}

/** Whether a dependency holds its plugin back (a hard one that is not met). */
export const isProblem = (kind: PluginDependencyKind, status: PluginDependencyStatus) => status !== 'ok' && kind !== 'optional';

export const DEPENDENCY_KIND: Record<PluginDependencyKind, MessageKey> = {
  requires: 'dependencies.kindRequires',
  optional: 'dependencies.kindOptional',
  capability: 'dependencies.kindCapability',
};

/** A plugin's load status in the graph: loaded, waiting (needs something, pending), broken (failed, missing), other. */
export function nodeTone(status: string): 'ok' | 'waiting' | 'broken' | 'absent' | 'other' {
  if (status === 'loaded') return 'ok';
  if (status === 'needs-dependencies' || status === 'needs-configuration' || status === 'pending') return 'waiting';
  if (status === 'failed' || status === 'missing') return 'broken';
  if (status === 'absent') return 'absent';
  return 'other';
}

const NODE_STATUS: Record<string, MessageKey> = {
  loaded: 'serverMarketplace.statusLoaded',
  pending: 'serverMarketplace.statusPending',
  failed: 'serverMarketplace.statusFailed',
  skipped: 'serverMarketplace.statusSkipped',
  removed: 'serverMarketplace.statusRemoved',
  'needs-configuration': 'serverMarketplace.statusNeedsConfiguration',
  'needs-dependencies': 'dependencies.statusNeedsDependencies',
  missing: 'dependencies.statusMissing',
  absent: 'dependencies.statusNotInstalled',
};

/** A plugin's load status in the reader's language (unknown ones as the server wrote them). */
export function useNodeStatusText(): (status: string) => string {
  const { t } = useI18n();
  return useCallback((status: string) => (NODE_STATUS[status] ? t(NODE_STATUS[status]) : status), [t]);
}

/** `>=1.2` as written; `*` and empty as "any version". */
export function useRangeText(): (range: string | undefined) => string {
  const { t } = useI18n();
  return useCallback((range: string | undefined) => (!range || range === '*' ? t('dependencies.anyVersion') : range), [t]);
}

/** One line per plan conflict: what stops the action, in the reader's language. */
export function useConflictText(): (conflict: ServerPluginPlanConflict) => string {
  const { t } = useI18n();
  const rangeText = useRangeText();
  return useCallback((c: ServerPluginPlanConflict) => {
    const range = rangeText(c.range);
    switch (c.reason) {
      case 'missing': return t('dependencies.conflictMissing', { id: c.id });
      case 'incompatible': return c.found
        ? t('dependencies.conflictIncompatible', { id: c.id, found: c.found, range })
        : t('dependencies.conflictIncompatibleNone', { id: c.id, range });
      case 'needs-setup': return t('dependencies.conflictNeedsSetup', { id: c.id });
      case 'capability': return t('dependencies.conflictCapability', { id: c.id });
      case 'breaks-dependent': return t('dependencies.conflictBreaksDependent', { id: c.id, range });
      case 'cycle': return t('dependencies.conflictCycle', { id: c.id });
      case 'invalid': return t('dependencies.conflictInvalid', { id: c.id });
      case 'blocked': return t('dependencies.conflictBlocked', { id: c.id });
      default: return c.message ? `${c.id}: ${c.message}` : `${c.id}: ${c.reason}`;
    }
  }, [t, rangeText]);
}

/**
 * The installed package a plugin id names: its `pluginId`, its id, or the words after `plugin` in its package name
 * (`@qodalis/cli-server-plugin-users` is `users`).
 */
export function findPluginPackage(packages: readonly InstalledPluginDto[] | null | undefined, id: string): InstalledPluginDto | undefined {
  const key = pluginKey(id);
  return (packages ?? []).find(p => p.pluginId === id || p.id === id)
    ?? (packages ?? []).find(p => (p.pluginId ? pluginKey(p.pluginId) : packagePluginKey(p.id)) === key);
}

/** The marketplace's server plugins searching `id`, for a dependency this server does not have. */
export function marketplaceSearchPath(id: string): string {
  return `/plugins?${new URLSearchParams({ tab: 'marketplace', kind: 'server', q: id })}`;
}

/** Where a plugin id leads: its details page when installed, else the marketplace searching it. */
export function dependencyPath(packages: readonly InstalledPluginDto[] | null | undefined, id: string): { path: string; installed: boolean } {
  const pkg = findPluginPackage(packages, id);
  return pkg ? { path: pluginPath(pkg.id), installed: true } : { path: marketplaceSearchPath(id), installed: false };
}

/**
 * What stops the action and whether it can be forced: install with any conflict is blocked; update is forced past
 * plugins whose range the new version leaves (`breaks-dependent`), blocked by anything else; remove is forced past its
 * dependents.
 */
export function planBlock(action: ServerPluginPlanAction, plan: ServerPluginPlan | null): 'none' | 'force' | 'blocked' {
  if (!plan) return 'none';
  if (action === 'remove') return plan.dependents.length > 0 || plan.conflicts.length > 0 ? 'force' : 'none';
  if (plan.conflicts.length === 0) return plan.ok ? 'none' : 'blocked';
  if (action === 'update' && plan.conflicts.every(c => c.reason === 'breaks-dependent')) return 'force';
  return 'blocked';
}

/** The key prefix of the servers' notification for a plugin waiting for its dependencies (kind `plugin`). */
export const DEPENDENCY_NOTIFICATION_PREFIX = 'plugin.needs-dependencies:';

/** Calls `refresh` when a plugin starts or stops waiting for its dependencies (its notification changes). */
export function useDependencyNotifications(refresh: () => void) {
  const subscribe = useOptionalWebSocket()?.subscribe;
  useEffect(() => subscribe?.(NOTIFICATION_CHANGED_EVENT, event => {
    if (typeof event.data.key === 'string' && event.data.key.startsWith(DEPENDENCY_NOTIFICATION_PREFIX)) refresh();
  }), [subscribe, refresh]);
}
