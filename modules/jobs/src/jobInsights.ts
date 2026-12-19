import type { JobDto, JobRunDto, JobStatsResponse, RecentRunDto } from './types';

/** What a run ended as, whatever the server calls it. */
export type Outcome = 'succeeded' | 'failed' | 'cancelled' | 'running';

/** Bottom to top in a stacked column, and the order of the legend. */
export const OUTCOMES: readonly Outcome[] = ['succeeded', 'failed', 'cancelled', 'running'];

export function outcomeOf(status: string): Outcome {
  switch (status.toLowerCase()) {
    case 'completed':
    case 'succeeded':
    case 'success':
      return 'succeeded';
    case 'failed':
    case 'error':
    case 'timed_out':
    case 'timedout':
      return 'failed';
    case 'running':
    case 'pending':
    case 'retrying':
      return 'running';
    default:
      return 'cancelled';
  }
}

/** The theme color of each outcome (status colors: they carry state, and every chart has a legend). */
export const OUTCOME_COLORS: Record<Outcome, string> = {
  succeeded: 'var(--qcli-success)',
  failed: 'var(--qcli-error)',
  cancelled: 'var(--qcli-subtle)',
  running: 'var(--qcli-info)',
};

/** Status filter of the jobs list: what the job is doing now, or how its last run ended. */
export type JobStatusFilter = 'all' | 'active' | 'running' | 'paused' | 'stopped' | 'failing';
export const JOB_STATUS_FILTERS: readonly JobStatusFilter[] = ['all', 'active', 'running', 'paused', 'stopped', 'failing'];

export interface JobFilters {
  search: string;
  status: JobStatusFilter;
  group: string;
  /** The job must have every one of these tags (ignoring case). */
  tags?: string[];
}

/**
 * Whether the job holds a run slot: running, a current run, or `activeRuns` > 0 (a run between retries or before its
 * first attempt has an execution id). A busy job refuses "Run now" under the skip overlap policy.
 */
export function isJobBusy(job: Pick<JobDto, 'status' | 'currentExecutionId' | 'activeRuns'>): boolean {
  return job.status === 'running' || !!job.currentExecutionId || (job.activeRuns ?? 0) > 0;
}

export function matchesJobStatus(job: JobDto, status: JobStatusFilter): boolean {
  switch (status) {
    case 'all':
      return true;
    case 'active':
      return job.status === 'active' || job.status === 'scheduled' || job.status === 'running';
    case 'running':
      return isJobBusy(job);
    case 'failing':
      return !!job.lastRunStatus && outcomeOf(job.lastRunStatus) === 'failed';
    default:
      return job.status === status;
  }
}

/** Whether the job has every tag in `tags`, ignoring case. */
export function jobHasTags(job: JobDto, tags: string[]): boolean {
  const own = new Set((job.tags ?? []).map(t => t.toLowerCase()));
  return tags.every(t => own.has(t.toLowerCase()));
}

/**
 * Jobs whose name, id, description, group or a tag contain the search (any case), with the status asked for, the group asked for (any case)
 * and every tag asked for.
 */
export function filterJobs(jobs: JobDto[], filters: JobFilters): JobDto[] {
  const search = filters.search.trim().toLowerCase();
  const tags = filters.tags ?? [];
  return jobs.filter(job =>
    matchesJobStatus(job, filters.status)
    && (!filters.group || (job.group ?? '').toLowerCase() === filters.group.toLowerCase())
    && jobHasTags(job, tags)
    && (!search || [job.name, job.id, job.description, job.group, ...(job.tags ?? [])].some(v => v?.toLowerCase().includes(search))),
  );
}

/** Tags of the jobs, sorted, one spelling per tag (ignoring case); empty for servers without tags. */
export function jobTags(jobs: JobDto[]): string[] {
  const byKey = new Map<string, string>();
  for (const tag of jobs.flatMap(j => j.tags ?? [])) {
    if (!byKey.has(tag.toLowerCase())) byKey.set(tag.toLowerCase(), tag);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

/** Groups of the jobs, sorted, without blanks. */
export function jobGroups(jobs: JobDto[]): string[] {
  return [...new Set(jobs.map(j => j.group).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export function countByStatus(jobs: JobDto[]): Record<JobStatusFilter, number> {
  return Object.fromEntries(JOB_STATUS_FILTERS.map(s => [s, jobs.filter(j => matchesJobStatus(j, s)).length])) as Record<JobStatusFilter, number>;
}

export interface RunStats {
  total: number;
  succeeded: number;
  failed: number;
  cancelled: number;
  running: number;
  /** Succeeded out of the finished runs that succeeded or failed; null without any. */
  successRate: number | null;
  /** Milliseconds, over finished runs with a duration; null without any. */
  avgDuration: number | null;
  p95Duration: number | null;
  maxDuration: number | null;
}

/** The value below which `p` (0..1) of the sorted values fall (nearest rank). */
export function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const rank = Math.ceil(p * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

export function runStats(runs: Pick<JobRunDto, 'status' | 'duration'>[]): RunStats {
  const counts: Record<Outcome, number> = { succeeded: 0, failed: 0, cancelled: 0, running: 0 };
  const durations: number[] = [];
  for (const run of runs) {
    const outcome = outcomeOf(run.status);
    counts[outcome]++;
    if (outcome !== 'running' && typeof run.duration === 'number' && Number.isFinite(run.duration)) durations.push(run.duration);
  }
  durations.sort((a, b) => a - b);
  const decided = counts.succeeded + counts.failed;
  return {
    total: runs.length,
    ...counts,
    successRate: decided > 0 ? counts.succeeded / decided : null,
    avgDuration: durations.length ? durations.reduce((sum, d) => sum + d, 0) / durations.length : null,
    p95Duration: percentile(durations, 0.95),
    maxDuration: durations.length ? durations[durations.length - 1] : null,
  };
}

/** Runs of each job (newest first, as listed). */
export function runsByJob(runs: JobRunDto[]): Map<string, JobRunDto[]> {
  const byJob = new Map<string, JobRunDto[]>();
  for (const run of runs) {
    const list = byJob.get(run.jobId);
    if (list) list.push(run);
    else byJob.set(run.jobId, [run]);
  }
  return byJob;
}

/** Time ranges of the jobs page. */
export type RunRange = '1h' | '24h' | '7d';
export const RUN_RANGES: readonly RunRange[] = ['1h', '24h', '7d'];

const HOUR = 3_600_000;
/** Length and number of columns of each range: 5 minutes, an hour, 6 hours. */
export const RANGE_SPEC: Record<RunRange, { span: number; buckets: number }> = {
  '1h': { span: HOUR, buckets: 12 },
  '24h': { span: 24 * HOUR, buckets: 24 },
  '7d': { span: 7 * 24 * HOUR, buckets: 28 },
};

export interface RunBucket {
  /** Start and end of the column (ms since the epoch). */
  start: number;
  end: number;
  counts: Record<Outcome, number>;
  total: number;
}

/**
 * The range cut into equal columns, the last one holding `now` (aligned to the column size, so they do not shift on every
 * refresh), with each run counted in the column it started in. Runs outside the range are left out.
 */
export function bucketRuns(runs: Pick<JobRunDto, 'status' | 'startedAt'>[], range: RunRange, now: number): RunBucket[] {
  const { span, buckets: count } = RANGE_SPEC[range];
  const size = span / count;
  const end = rangeEnd(now, size);
  const start = end - span;
  const buckets: RunBucket[] = Array.from({ length: count }, (_, i) => ({
    start: start + i * size,
    end: start + (i + 1) * size,
    counts: { succeeded: 0, failed: 0, cancelled: 0, running: 0 },
    total: 0,
  }));
  for (const run of runs) {
    const time = Date.parse(run.startedAt);
    if (!Number.isFinite(time) || time < start || time >= end) continue;
    const bucket = buckets[Math.floor((time - start) / size)];
    bucket.counts[outcomeOf(run.status)]++;
    bucket.total++;
  }
  return buckets;
}

/** Start of the range (ISO 8601), for the server's `since`. */
export function rangeSince(range: RunRange, now: number): string {
  const { span, buckets } = RANGE_SPEC[range];
  const size = span / buckets;
  return new Date(rangeEnd(now, size) - span).toISOString();
}

/** End of the column `now` falls in (after `now`, even on a column edge). */
function rangeEnd(now: number, size: number): number {
  return (Math.floor(now / size) + 1) * size;
}

// The kit's, shared with the Console's commands and events pages
export { shortDuration } from '@qodalis/console-kit';

/** End (exclusive) of the range's last column, as an ISO string, for the server's `until`. */
export function rangeUntil(range: RunRange, now: number): string {
  const { span, buckets } = RANGE_SPEC[range];
  return new Date(rangeEnd(now, span / buckets)).toISOString();
}

/** A job's results in the range: its success rate and last runs (newest first). */
export interface JobSummary {
  successRate: number | null;
  /** Newest first; runs counted from the loaded list carry their id. */
  recent: RecentRunDto[];
}

/** The page's numbers, from the server's statistics or counted from loaded runs. */
export interface JobInsights {
  buckets: RunBucket[];
  stats: RunStats;
  lastFailureAt: string | null;
  jobs: Map<string, JobSummary>;
}

/** Counted from loaded runs (servers before 1.0.0-beta.19). */
export function insightsFromRuns(runs: JobRunDto[], range: RunRange, now: number): JobInsights {
  const jobs = new Map<string, JobSummary>();
  for (const [jobId, list] of runsByJob(runs)) {
    jobs.set(jobId, { successRate: runStats(list).successRate, recent: list.slice(0, 12) });
  }
  return {
    buckets: bucketRuns(runs, range, now),
    stats: runStats(runs),
    lastFailureAt: runs.find(run => outcomeOf(run.status) === 'failed')?.startedAt ?? null,
    jobs,
  };
}

/**
 * From `GET /jobs/stats`. A server that leaves null values out of its JSON (e.g. .NET with `WhenWritingNull`) sends
 * no `successRate` when no run finished: read a missing value as null, never as a number.
 */
export function insightsFromStats(response: JobStatsResponse): JobInsights {
  const { totals } = response;
  return {
    buckets: response.buckets.map(bucket => {
      const start = Date.parse(bucket.start);
      const counts = { succeeded: bucket.succeeded, failed: bucket.failed, cancelled: bucket.cancelled, running: bucket.running };
      return { start, end: start + response.bucketMs, counts, total: counts.succeeded + counts.failed + counts.cancelled + counts.running };
    }),
    stats: {
      total: totals.total, succeeded: totals.succeeded, failed: totals.failed, cancelled: totals.cancelled, running: totals.running,
      successRate: totals.successRate ?? null, avgDuration: totals.avgDuration ?? null,
      p95Duration: totals.p95Duration ?? null, maxDuration: totals.maxDuration ?? null,
    },
    lastFailureAt: totals.lastFailureAt ?? null,
    jobs: new Map(response.jobs.map(job => [job.jobId, { successRate: job.successRate ?? null, recent: job.recent ?? [] }])),
  };
}

/**
 * How many runs of the job are going: the larger of `activeRuns` (slots held, servers 1.0.0-beta.51) and the running
 * list (servers 1.0.0-beta.23, else the current run).
 */
export function runningCount(job: Pick<JobDto, 'runningExecutionIds' | 'currentExecutionId' | 'activeRuns'>): number {
  return Math.max(job.activeRuns ?? 0, job.runningExecutionIds?.length ?? (job.currentExecutionId ? 1 : 0));
}

/**
 * "2 of 3 running", "1 of 1 running, 1 queued": shown when a job may run several times at once or a run is queued;
 * null otherwise (the status already says running).
 */
export function runningSummary(job: Pick<JobDto, 'runningExecutionIds' | 'currentExecutionId' | 'activeRuns' | 'queued' | 'maxConcurrentRuns'>):
  { key: 'jobs.runningOf' | 'jobs.runningOfQueued'; params: { running: number; max: number } } | null {
  const running = runningCount(job);
  const max = job.maxConcurrentRuns ?? 1;
  if (!job.queued && (max <= 1 || running === 0)) return null;
  return { key: job.queued ? 'jobs.runningOfQueued' : 'jobs.runningOf', params: { running, max } };
}
