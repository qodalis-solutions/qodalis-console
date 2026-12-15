import type { JobFilterQuery, JobRunsParams } from './api';
import type { Outcome, RunRange } from './jobInsights';

/** The filters of the jobs page that are set (not their default): search, status, group, each tag and the range. */
export function activeFilterCount(filters: { search: string; status: string; group: string; tags: readonly string[]; range: RunRange }): number {
  return (filters.search.trim() ? 1 : 0)
    + (filters.status !== 'all' ? 1 : 0)
    + (filters.group ? 1 : 0)
    + filters.tags.length
    + (filters.range !== '24h' ? 1 : 0);
}

/** Whether the screen is wide enough to show the filters open by default (Tailwind's `sm`). */
export function wideScreen(): boolean {
  try {
    return typeof window.matchMedia !== 'function' || window.matchMedia('(min-width: 640px)').matches;
  } catch {
    return true;
  }
}

/** The views of the jobs page (`?tab=`): the jobs list, or the runs of the shown jobs. */
export const JOBS_TABS = ['jobs', 'runs'] as const;
export type JobsTab = (typeof JOBS_TABS)[number];

export function parseJobsTab(value: string | null): JobsTab {
  return JOBS_TABS.includes(value as JobsTab) ? value as JobsTab : 'jobs';
}

/**
 * The run status the servers filter by for each result filter. The servers match one status exactly, so "failed"
 * (failed, timed out, error, ...) has none: its runs are paged from the loaded ones, never left out.
 */
const OUTCOME_STATUS: Record<Outcome, string | null> = { succeeded: 'completed', failed: null, cancelled: 'cancelled', running: 'running' };
/** The run statuses of each result on a server that reads `runStatus`: failed also covers the runs that timed out. */
const OUTCOME_RUN_STATUS: Record<Outcome, string[]> = { succeeded: ['completed'], failed: ['failed', 'timed_out'], cancelled: ['cancelled'], running: ['running'] };
/** Above this many jobs the run list and the run statistics are not asked for by job ids (the URL would get too long). */
export const MAX_QUERY_JOBS = 50;

/**
 * How the run statistics of the shown jobs are got: from the server for all jobs (`null`), for these jobs (ids), or
 * counted from the loaded runs (`'loaded'`) when the ids would not fit in a URL.
 */
export type StatsJobs = string[] | null | 'loaded' | { filter: JobFilterQuery };

export function statsJobsQuery(
  filtersSet: boolean,
  jobIds: readonly string[],
  totalJobs: number,
  /** The filters, when the server applies them itself: they are sent instead of ids. */
  serverFilter?: JobFilterQuery,
): StatsJobs {
  if (!filtersSet) return null;
  if (totalJobs > 0 && jobIds.length === totalJobs) return null;
  if (jobIds.length === 0) return [];
  if (serverFilter) return { filter: serverFilter };
  if (jobIds.length > MAX_QUERY_JOBS) return 'loaded';
  return [...jobIds];
}

/**
 * The server query of the run list, paged by the server (`GET /jobs/executions` with limit and offset), or null
 * when the server cannot answer it and the loaded runs are paged in the page instead: a picked chart column (the
 * API has no end time), the failed result (several statuses) on a server without `runStatus`, or filters matching more than `MAX_QUERY_JOBS` jobs (or none). `since` and the page are
 * added when loading.
 */
export function runsPageQuery(view: {
  filters: { search: string; status: string; group: string; tags: readonly string[] };
  /** Ids of the jobs the filters match. */
  jobIds: readonly string[];
  outcome: Outcome | null;
  windowPicked: boolean;
  /** Whether the server applies the job filters itself (no id list, so any number of jobs). */
  serverFilters?: boolean;
  /**
   * The server pages the runs (`page`/`size`, `until`) and applies the job filters: no job ids are needed (the jobs
   * need not be loaded) and a picked window is asked for with `since` and `until`.
   */
  paged?: boolean;
  /**
   * The paged server reads `runStatus` (the result goes as run statuses and `status` stays the job state). False for
   * one that does not: the result is the `status` again, with its limits.
   */
  runStatus?: boolean;
  /**
   * The paged server announces `jobState`: the job state goes as `jobState` (so `running` is a job state, and `status`
   * is only a run status). False for one that does not: it goes in the filter as `status`, `running` stays with the page.
   */
  jobState?: boolean;
}): Omit<JobRunsParams, 'since' | 'until' | 'limit' | 'offset'> | null {
  if (view.windowPicked && !view.paged) return null;
  const query: Omit<JobRunsParams, 'since' | 'until' | 'limit' | 'offset'> = {};
  if (view.outcome) {
    if (view.paged && view.runStatus) {
      query.runStatus = [...OUTCOME_RUN_STATUS[view.outcome]];
    } else {
      const status = OUTCOME_STATUS[view.outcome];
      if (!status) return null;
      query.status = status;
    }
  }
  const { search, status, group, tags } = view.filters;
  if (!search.trim() && status === 'all' && tags.length === 0) {
    if (group) query.group = group;
    return query;
  }
  const jobStateParam = !!view.paged && !!view.jobState && !!view.serverFilters;
  if (view.paged && !view.serverFilters) return null;
  if (view.jobIds.length === 0 && !view.paged) return null;
  if (jobStateParam) {
    if (status !== 'all') query.jobState = status;
    query.filter = { search, status: 'all', tags: [...tags], group };
    return query;
  }
  if (view.serverFilters) {
    // `status` means the run's status when a result is picked (without `runStatus`): a job state cannot go with it
    if (query.status && status !== 'all') return null;
    // `running` is a job state in the filter but a run status on /executions: the server reads the other one (also with `runStatus`)
    if (status === 'running') return null;
    query.filter = { search, status, tags: [...tags], group };
    return query;
  }
  if (view.jobIds.length > MAX_QUERY_JOBS) return null;
  query.jobs = [...view.jobIds];
  return query;
}
