import {
  StatCard, SkeletonStatCard, createApi, createTranslations, useApi, useAsync, useConsole, useLiveReload,
  type AttentionItem, type ConsoleExtensionContext, type PaletteEntry,
} from '@qodalis/console-kit';
import { listFlows, listRuns, listSources, taskCount } from './api';
import { useI18n } from './i18n';
import { messages } from './messages';
import type { FlowRun } from './types';

const DAY = 24 * 3_600_000;
/** Palette: the first flows by name. */
export const PALETTE_FLOWS = 50;
/** Flows listed in "Needs attention". */
const MAX_ATTENTION = 10;

/** Local midnight, as the ISO time runs are counted from ("today"). */
export const startOfToday = (now = new Date()) => new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();

/** A run that failed: `timed_out` counts, the server sends it as `flow:run-failed` too. */
const FAILURES = ['failed', 'timed_out'] as const;

/** Enabled flows, and runs and failed runs since local midnight: totals only (one row asked for). */
async function flowStats(api: ReturnType<typeof createApi>, now = new Date()) {
  const from = startOfToday(now);
  const [enabled, today, ...failed] = await Promise.all([
    listFlows(api, { enabled: true, size: 1 }),
    listRuns(api, { from, size: 1 }),
    ...FAILURES.map(status => listRuns(api, { from, status, size: 1 })),
  ]);
  return { enabled: enabled?.total ?? 0, today: today?.total ?? 0, failed: failed.reduce((n, p) => n + (p?.total ?? 0), 0) };
}

/** Overview: how many flows are enabled and how many runs there were today, how many of them failed. */
export function FlowsCard() {
  const { t, formatNumber } = useI18n();
  const api = useApi();
  const { navigate, hasPermission } = useConsole();
  const stats = useAsync(() => flowStats(api), [api]);
  useLiveReload('flow:*', stats.refresh, { delay: 2000 });
  // Tasks for the person: only with `flows:tasks`, and only where the server has them
  const tasks = useAsync(() => (hasPermission('flows:tasks') ? taskCount(api).catch(() => null) : Promise.resolve(null)), [api, hasPermission]);
  useLiveReload('flow:task-*', tasks.refresh, { delay: 2000 });
  const tile = (label: string, value: number | undefined, to: string, labelKey: string) => (
    <button type="button" onClick={() => navigate(to)} aria-label={`${labelKey}: ${value ?? ''}`} className="flex-1 min-w-[140px] text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
      {value === undefined && stats.loading ? <SkeletonStatCard label={label} /> : <StatCard label={label} value={value === undefined ? '—' : formatNumber(value)} />}
    </button>
  );
  return (
    <div className="flex flex-wrap gap-3">
      {tile(t('flows.overview.enabled'), stats.data?.enabled, '/?enabled=true', t('flows.overview.enabled'))}
      {tile(t('flows.overview.runsToday'), stats.data?.today, '/runs', t('flows.overview.runsToday'))}
      {tile(t('flows.overview.failedToday'), stats.data?.failed, '/runs?rstatus=failed,timed_out', t('flows.overview.failedToday'))}
      {tasks.data && tile(t('flows.overview.tasks'), tasks.data.open, '/tasks', t('flows.overview.tasks'))}
    </div>
  );
}

/** "Needs attention": flows with runs that failed in the last 24 hours (one item per flow, the most failing first), then the definition sources with an error. */
export async function failingFlows(context: ConsoleExtensionContext, now = Date.now()): Promise<AttentionItem[]> {
  const [flows, sources] = await Promise.all([failedRuns(context, now), sourceErrors(context)]);
  return [...flows, ...sources];
}

/** The sources with an error: only for `flows:admin` (the sources are theirs to see), and never a reason to lose the other items. */
async function sourceErrors(context: ConsoleExtensionContext): Promise<AttentionItem[]> {
  if (!context.hasPermission('flows:admin')) return [];
  const api = createApi(context.fetch);
  const { t } = createTranslations(messages, context.language);
  const sources = await listSources(api).catch(() => null);
  return (sources ?? [])
    .filter(source => !!source.error)
    .map(source => ({
      id: `source:${source.id}`,
      level: 'error' as const,
      title: source.title || source.id,
      detail: t('flows.overview.sourceError', { error: source.error ?? '' }),
      time: source.lastLoadedAt,
      path: '/sources',
    }));
}

async function failedRuns(context: ConsoleExtensionContext, now = Date.now()): Promise<AttentionItem[]> {
  const api = createApi(context.fetch);
  const { t } = createTranslations(messages, context.language);
  const from = new Date(now - DAY).toISOString();
  const pages = await Promise.all(FAILURES.map(status => listRuns(api, { from, status, size: 100 })));
  const byFlow = new Map<string, { name: string; runs: FlowRun[] }>();
  for (const run of pages.flatMap(p => p?.items ?? [])) {
    const entry = byFlow.get(run.flowId) ?? { name: run.flowName, runs: [] };
    entry.runs.push(run);
    byFlow.set(run.flowId, entry);
  }
  return [...byFlow.entries()]
    .sort(([, a], [, b]) => b.runs.length - a.runs.length || a.name.localeCompare(b.name))
    .slice(0, MAX_ATTENTION)
    .map(([flowId, { name, runs }]) => ({
      id: flowId,
      level: 'error' as const,
      title: name,
      detail: t('flows.overview.failing', { count: runs.length }),
      time: runs.map(r => r.startedAt ?? r.createdAt).sort().reverse()[0],
      path: `/${encodeURIComponent(flowId)}?tab=runs&rstatus=failed,timed_out`,
    }));
}

/** The command palette: the first 50 flows by name (the server's best matches for typed text), "Flow: <title>" → its page. */
export async function flowEntries(context: ConsoleExtensionContext, query = ''): Promise<PaletteEntry[]> {
  const api = createApi(context.fetch);
  const { t } = createTranslations(messages, context.language);
  const page = await listFlows(api, { q: query.trim() || undefined, size: PALETTE_FLOWS }).catch(() => null);
  return [...(page?.items ?? [])]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(flow => ({
      id: flow.id,
      label: t('flows.palette.flow', { title: flow.title || flow.name }),
      hint: flow.name,
      icon: '⚡',
      path: `/${encodeURIComponent(flow.id)}`,
    }));
}
