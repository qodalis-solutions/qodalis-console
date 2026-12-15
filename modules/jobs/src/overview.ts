import {
  createTranslations,
  useConsole,
  type AttentionItem,
  type ConsoleExtensionContext,
  type PaletteEntry,
} from '@qodalis/console-kit';
import { ApiError, bindFetch } from './client';
import { getJob, getJobsPage, getJobStats, getRecentRuns } from './api';
import { messages } from './messages';
import {
  RANGE_SPEC,
  insightsFromRuns,
  insightsFromStats,
  outcomeOf,
  rangeSince,
  rangeUntil,
  type JobInsights,
} from './jobInsights';

/** Failing jobs listed in "Needs attention", worst first. */
const MAX_FAILING = 5;

/** The page's path of a job. */
export const jobPath = (id: string) => `/${encodeURIComponent(id)}`;

/** Binds the module's requests to the Console's `fetch` of the context it renders in. */
export function useBoundFetch(): void {
  bindFetch(useConsole().fetch);
}

/** The last 24 hours' statistics: the server's own, or counted from its runs (servers before 1.0.0-beta.19). */
async function insights24h(now = Date.now()): Promise<JobInsights> {
  try {
    const response = await getJobStats({ since: rangeSince('24h', now), until: rangeUntil('24h', now), buckets: RANGE_SPEC['24h'].buckets });
    if (Array.isArray(response?.buckets) && Array.isArray(response.jobs) && response.totals) return insightsFromStats(response);
  } catch (err) {
    if (!(err instanceof ApiError && (err.status === 404 || err.status === 501))) throw err;
  }
  const { runs } = await getRecentRuns({ since: rangeSince('24h', now) }, 500);
  return insightsFromRuns(runs, '24h', now);
}

/** "Needs attention": jobs whose runs failed in the last 24 hours, the worst first. */
export async function failingJobs(context: ConsoleExtensionContext): Promise<AttentionItem[]> {
  bindFetch(context.fetch);
  const { t, formatNumber } = createTranslations(messages, context.language);
  const insights = await insights24h();
  const worst = [...insights.jobs.entries()]
    .filter(([, summary]) => summary.successRate !== null && summary.successRate < 1)
    .sort(([, a], [, b]) => (a.successRate ?? 1) - (b.successRate ?? 1))
    .slice(0, MAX_FAILING);
  // Only the names of the few listed jobs, not the whole job list
  const names = new Map(await Promise.all(worst.map(async ([jobId]) => {
    const job = await getJob(jobId).catch(() => null);
    return [jobId, job && !Array.isArray(job) && typeof job.name === 'string' ? job.name : undefined] as const;
  })));
  return worst
    .map(([jobId, summary]) => ({
      id: jobId,
      level: 'error' as const,
      title: names.get(jobId) ?? jobId,
      detail: `${t('overview.jobFailing', { rate: formatNumber(summary.successRate ?? 0, { style: 'percent', maximumFractionDigits: 1 }) })} · ${t('overview.inLast24h')}`,
      time: summary.recent.find(run => outcomeOf(run.status) === 'failed')?.startedAt,
      path: jobPath(jobId),
    }));
}

/** Jobs the palette lists: a first page for an empty query, the server's best matches for typed text. */
const PALETTE_JOBS = 10;

/**
 * The command palette: the jobs to jump to. Typed text is searched on the server (`?q=&page=1&size=10`), never by
 * loading every job; an empty query lists the first page. `query` is the second argument the palette passes to
 * providers that search (the core palette does not pass it yet and asks with the empty query).
 */
export async function jobEntries(context: ConsoleExtensionContext, query = ''): Promise<PaletteEntry[]> {
  bindFetch(context.fetch);
  const items = await getJobsPage({ page: 1, size: PALETTE_JOBS, q: query.trim() || undefined }).then(page => page.items, () => []);
  return items.map(job => ({
    id: job.id,
    label: job.name,
    hint: [job.group, job.id].filter(Boolean).join(' · '),
    icon: '⏱',
    path: jobPath(job.id),
  }));
}
