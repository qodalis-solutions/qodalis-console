import { fetchAllPages, pageOrSlice, type PagedAnswer } from '@qodalis/console-kit';
import { ApiError, apiFetch } from './client';
import { filterJobs, type JobStatusFilter } from './jobInsights';
import type { JobDto, JobExecutionDto, JobHistoryResponse, JobLogEntry, JobRunDto, JobRunsResponse, JobStatsResponse } from './types';

/** The jobs plugin's API, the same on the three servers. */
export const API = '/api/v1/qcli/jobs';

/** What the server's paged jobs list takes (`page` 1-based, `size` 1..100; the filters run before paging). */
export interface JobsPageQuery {
  page: number;
  size: number;
  /** Text in the job's id, name, description, group or a tag. */
  q?: string;
  /** The job state; omitted for `all`. */
  status?: string;
  /** Every tag must match. */
  tags?: string[];
  group?: string;
}

const isPaged = (answer: unknown): boolean => {
  const a = answer as { items?: unknown; total?: unknown } | null;
  return !!a && !Array.isArray(a) && Array.isArray(a.items) && typeof a.total === 'number';
};

/**
 * One page of the jobs, by name (`GET /jobs?page=&size=&q=&status=&tag=&group=`). A server that does not page yet
 * answers every job: they are filtered and cut to the page here.
 */
export async function getJobsPage(query: JobsPageQuery): Promise<PagedAnswer<JobDto>> {
  const params = new URLSearchParams({ page: String(query.page), size: String(query.size) });
  if (query.q?.trim()) params.set('q', query.q.trim());
  if (query.status && query.status !== 'all') params.set('status', query.status);
  query.tags?.forEach(tag => params.append('tag', tag));
  if (query.group) params.set('group', query.group);
  const answer = await apiFetch<unknown>(`/api/v1/qcli/jobs?${params}`);
  if (!Array.isArray(answer)) return pageOrSlice<JobDto>(answer, query.page, query.size, (a: { jobs?: JobDto[] }) => a?.jobs ?? []);
  const rows = filterJobs(answer as JobDto[], {
    search: query.q ?? '', status: (query.status ?? 'all') as JobStatusFilter, group: query.group ?? '', tags: query.tags,
  }).sort((a, b) => (a.name ?? a.id).toLowerCase().localeCompare((b.name ?? b.id).toLowerCase()));
  return pageOrSlice<JobDto>(rows, query.page, query.size);
}

/** What the jobs facets are asked for: the list's own filters (`GET /jobs/facets`). */
export interface JobFacetsQuery {
  q?: string;
  /** The job state; omitted for `all`. */
  status?: string;
  tags?: string[];
  group?: string;
}

/** The counts behind the filters' choices, for the current search and filters; each facet leaves out its own filter. */
export interface JobFacets {
  /** Jobs matching every filter. */
  total: number;
  byStatus: Record<'active' | 'running' | 'paused' | 'stopped' | 'failing', number>;
  tags: { tag: string; count: number }[];
  groups: { group: string; count: number }[];
}

const FACET_STATUSES = ['active', 'running', 'paused', 'stopped', 'failing'] as const;

function readFacets(answer: unknown): JobFacets | null {
  const a = answer as Partial<JobFacets> | null;
  if (!a || Array.isArray(a) || typeof a.total !== 'number' || !a.byStatus || typeof a.byStatus !== 'object') return null;
  return {
    total: a.total,
    byStatus: Object.fromEntries(FACET_STATUSES.map(s => [s, Number((a.byStatus as Record<string, unknown>)[s]) || 0])) as JobFacets['byStatus'],
    tags: Array.isArray(a.tags) ? a.tags.filter(t => typeof t?.tag === 'string') : [],
    groups: Array.isArray(a.groups) ? a.groups.filter(g => typeof g?.group === 'string') : [],
  };
}

/**
 * Counts for the jobs page's pickers (`GET /jobs/facets`): null on a server without it (404 or 405), which then
 * answers the jobs page's pickers from the full list instead.
 */
export async function getJobFacets(query: JobFacetsQuery = {}): Promise<JobFacets | null> {
  const params = new URLSearchParams();
  if (query.q?.trim()) params.set('q', query.q.trim());
  if (query.status && query.status !== 'all') params.set('status', query.status);
  query.tags?.forEach(tag => params.append('tag', tag));
  if (query.group) params.set('group', query.group);
  const qs = params.toString();
  try {
    return readFacets(await apiFetch<unknown>(`/api/v1/qcli/jobs/facets${qs ? `?${qs}` : ''}`));
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) return null;
    throw err;
  }
}

/** The facets and how many jobs the search and the other filters match whatever the status (the "all" button). */
export interface JobFacetsWithAll extends JobFacets {
  all: number;
}

export async function getJobFacetsWithAll(query: JobFacetsQuery = {}): Promise<JobFacetsWithAll | null> {
  const facets = await getJobFacets(query);
  if (!facets) return null;
  if (!query.status || query.status === 'all') return { ...facets, all: facets.total };
  // `total` applies the status too: asked again without it for the count of every status
  const every = await getJobFacets({ ...query, status: undefined });
  return { ...facets, all: every?.total ?? facets.total };
}

/**
 * Every job (pages of 100), only where it cannot be avoided: the jobs page on servers without `/jobs/facets` or the job
 * filters (pickers, counts) or whose run statistics fail, and its runs tab on servers that do not page the runs
 * (`/jobs/executions?page=`) or apply the job filters themselves.
 */
export function getAllJobs(): Promise<JobDto[]> {
  return fetchAllPages(({ page, size }) => getJobsPage({ page, size }));
}

/** How many jobs there are: one row asked for, the server's `total` read. */
export async function getJobsCount(): Promise<number> {
  return (await getJobsPage({ page: 1, size: 1 })).total;
}

export function getJob(id: string): Promise<JobDto> {
  return apiFetch<JobDto>(`/api/v1/qcli/jobs/${encodeURIComponent(id)}`);
}

export function triggerJob(id: string, params?: Record<string, unknown>): Promise<void> {
  return apiFetch<void>(`/api/v1/qcli/jobs/${encodeURIComponent(id)}/trigger`, params ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ params }) } : { method: 'POST' });
}

export function pauseJob(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/qcli/jobs/${encodeURIComponent(id)}/pause`, { method: 'POST' });
}

export function resumeJob(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/qcli/jobs/${encodeURIComponent(id)}/resume`, { method: 'POST' });
}

export function stopJob(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/qcli/jobs/${encodeURIComponent(id)}/stop`, { method: 'POST' });
}

export function cancelJob(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/qcli/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
}

/** Fields of `PUT /jobs/{id}`; intervals and timeouts as durations such as "30s" or "5m". */
export interface JobUpdate {
  description?: string;
  group?: string;
  /** Replaces the job's tags; `null` clears them (servers 1.0.0-beta.25). */
  tags?: string[] | null;
  /** Cron expression; replaces the interval. */
  schedule?: string;
  /** Replaces the schedule. */
  interval?: string;
  maxRetries?: number;
  timeout?: string;
  overlapPolicy?: string;
  /** A whole number of at least 1. */
  maxConcurrentRuns?: number;
}

export function updateJob(id: string, update: JobUpdate): Promise<void> {
  return apiFetch<void>(`/api/v1/qcli/jobs/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(update) });
}

/**
 * Job filters the server applies itself (servers announcing `jobs.filters` in `/capabilities`): instead of the id of
 * every matching job, which does not fit in a URL when hundreds match.
 */
export interface JobFilterQuery {
  /** Case-insensitive text in the job's id, name, description or group. */
  search?: string;
  /** The job state the Console's status filter uses; omitted for `all`. */
  status?: string;
  /** Every tag must match. */
  tags?: string[];
  group?: string;
}

/** The filters a server may announce in `/capabilities` (`jobs.filters`). */
export const JOB_FILTERS = ['search', 'status', 'tag', 'group'] as const;

/** Sets the filter parameters; `skipStatus` leaves the job state out where `status` already means a run's status. */
export function setJobFilterParams(query: URLSearchParams, filter: JobFilterQuery | undefined, skipStatus = false): void {
  if (!filter) return;
  if (filter.search?.trim()) query.set('search', filter.search.trim());
  if (filter.status && filter.status !== 'all' && !skipStatus) query.set('status', filter.status);
  filter.tags?.forEach(tag => query.append('tag', tag));
  if (filter.group) query.set('group', filter.group);
}

/** The filters the server announces for jobs; none for servers that do not (or that failed to answer). */
export async function getJobFilterSupport(): Promise<string[]> {
  try {
    const caps = await apiFetch<{ jobs?: { filters?: unknown } }>('/api/v1/qcli/capabilities');
    const filters = caps?.jobs?.filters;
    return Array.isArray(filters) ? filters.filter((f): f is string => typeof f === 'string') : [];
  } catch {
    return [];
  }
}

/** The names the server announces for the runs list besides the job filters. */
export const RUN_FILTER_JOB_STATE = 'jobState';
export const RUN_FILTER_RUN_STATUS = 'runStatus';

/** Whether the server applies every job filter itself. */
export function supportsJobFilters(announced: readonly string[]): boolean {
  return JOB_FILTERS.every(name => announced.includes(name));
}

export interface JobStatsParams {
  since: string;
  until?: string;
  buckets?: number;
  jobs?: string[];
  group?: string;
  /** Filters the server applies (instead of `jobs`). */
  filter?: JobFilterQuery;
}

/** Run statistics of a range counted by the server over every run (servers since 1.0.0-beta.19). */
export function getJobStats(params: JobStatsParams): Promise<JobStatsResponse> {
  const query = new URLSearchParams({ since: params.since });
  if (params.until) query.set('until', params.until);
  if (params.buckets !== undefined) query.set('buckets', String(params.buckets));
  if (params.jobs?.length) query.set('job', params.jobs.join(','));
  if (params.group) query.set('group', params.group);
  setJobFilterParams(query, params.filter);
  return apiFetch<JobStatsResponse>(`/api/v1/qcli/jobs/stats?${query}`);
}

export interface JobHistoryParams {
  limit?: number;
  offset?: number;
  /** Only runs with this status (e.g. `failed`). */
  status?: string;
}

export function getJobHistory(id: string, params: JobHistoryParams = {}, signal?: AbortSignal): Promise<JobHistoryResponse> {
  const query = new URLSearchParams();
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  if (params.offset !== undefined) query.set('offset', String(params.offset));
  if (params.status) query.set('status', params.status);
  const qs = query.toString();
  return apiFetch<JobHistoryResponse>(`/api/v1/qcli/jobs/${encodeURIComponent(id)}/history${qs ? `?${qs}` : ''}`, { signal });
}

export interface JobLogsQuery {
  /** 1-based. */
  page: number;
  size: number;
  /** Only lines of this level (the server compares case-insensitively). */
  level?: string;
}

export interface JobLogsPage extends PagedAnswer<JobLogEntry> {
  /** The run itself, from servers that do not page the lines yet (they answer the whole run). */
  execution?: JobExecutionDto;
}

/** One page of a run's log lines, oldest first (`GET /jobs/{id}/history/{execId}?page=&size=&level=`). */
export async function getJobRunLogs(id: string, execId: string, query: JobLogsQuery, signal?: AbortSignal): Promise<JobLogsPage> {
  const params = new URLSearchParams({ page: String(query.page), size: String(query.size) });
  if (query.level) params.set('level', query.level);
  const answer = await apiFetch<unknown>(`/api/v1/qcli/jobs/${encodeURIComponent(id)}/history/${encodeURIComponent(execId)}?${params}`, { signal });
  const level = query.level?.toLowerCase();
  const paged = pageOrSlice<JobLogEntry>(answer, query.page, query.size, (run: Partial<JobExecutionDto> | null) =>
    (run?.logs ?? []).filter(line => !level || String(line.level ?? '').toLowerCase() === level));
  return isPaged(answer) ? paged : { ...paged, execution: (answer ?? undefined) as JobExecutionDto | undefined };
}

export function getJobExecution(id: string, execId: string, signal?: AbortSignal): Promise<JobExecutionDto> {
  return apiFetch<JobExecutionDto>(`/api/v1/qcli/jobs/${encodeURIComponent(id)}/history/${encodeURIComponent(execId)}`, { signal });
}

/** Deletes a finished run and its logs (servers since 1.0.0-beta.21; 409 while it runs). */
export function deleteJobRun(id: string, execId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/qcli/jobs/${encodeURIComponent(id)}/history/${encodeURIComponent(execId)}`, { method: 'DELETE' });
}

/** Deletes the job's finished runs, or only those with `status`; running runs are kept. */
export function deleteJobRuns(id: string, status?: string): Promise<{ deleted: number }> {
  const qs = status ? `?${new URLSearchParams({ status })}` : '';
  return apiFetch<{ deleted: number }>(`/api/v1/qcli/jobs/${encodeURIComponent(id)}/history${qs}`, { method: 'DELETE' });
}

export interface JobRunsParams {
  /** Only these jobs. */
  jobs?: string[];
  group?: string;
  /** The run's status (servers without `runStatus`; paged servers read `status` as a job state or a run status). */
  status?: string;
  /** Run statuses (`completed`, `failed`, `timed_out`...), one parameter each; paged servers with `runStatus` only. */
  runStatus?: string[];
  /** The job's state (servers announcing `jobState`): always a job state, so `running` is unambiguous and `status` stays a run status. */
  jobState?: string;
  /** Job filters the server applies (instead of `jobs`); its `status` is left out when `status` is set. */
  filter?: JobFilterQuery;
  /** Only runs started since this time (ISO 8601). */
  since?: string;
  /** Only runs started before this time (ISO 8601; paged servers). */
  until?: string;
  limit?: number;
  offset?: number;
}

function runsSearch(params: JobRunsParams): URLSearchParams {
  const query = new URLSearchParams();
  if (params.jobs?.length) query.set('job', params.jobs.join(','));
  if (params.group) query.set('group', params.group);
  if (params.status) query.set('status', params.status);
  if (params.jobState) query.set('jobState', params.jobState);
  params.runStatus?.forEach(s => query.append('runStatus', s));
  setJobFilterParams(query, params.filter, !!params.status);
  if (params.since) query.set('since', params.since);
  if (params.until) query.set('until', params.until);
  return query;
}

/** Runs across jobs, newest first (`GET /jobs/executions`, servers since 1.0.0-beta.15). */
export function getJobRuns(params: JobRunsParams = {}): Promise<JobRunsResponse> {
  const query = runsSearch(params);
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  if (params.offset !== undefined) query.set('offset', String(params.offset));
  const qs = query.toString();
  return apiFetch<JobRunsResponse>(`/api/v1/qcli/jobs/executions${qs ? `?${qs}` : ''}`);
}

/** One page of runs; `paged` is false when the server does not page them (the page was asked for by limit and offset). */
export interface JobRunsPage extends PagedAnswer<JobRunDto> {
  paged: boolean;
  /** Runs per run status for the same filters without the status one (`{ completed: 3, failed: 1 }`), when the server counts them. */
  byStatus?: Record<string, number>;
  /** The server answered a `runStatus` request with runs outside it (and sent no `byStatus`): it does not know the parameter. */
  runStatusIgnored?: true;
}

/** The `byStatus` of an answer: numeric values only; undefined when there is none. */
function readByStatus(answer: unknown): Record<string, number> | undefined {
  const raw = (answer as { byStatus?: unknown } | null)?.byStatus;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const counts: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) counts[key] = value;
  }
  return Object.keys(counts).length > 0 ? counts : undefined;
}

/**
 * One page of the runs across jobs (`GET /jobs/executions?page=&size=`, answering `{ items, total }` with the items
 * carrying `jobId` and `jobName`). A server that ignores `page` answers the old `{ items, total, limit, offset }`
 * for its default limit: the page is asked for again by limit and offset, and `legacy` skips the first try next time.
 */
export async function getJobRunsPage(params: Omit<JobRunsParams, 'limit' | 'offset'>, page: number, size: number, legacy = false): Promise<JobRunsPage> {
  if (!legacy) {
    const query = runsSearch(params);
    query.set('page', String(page));
    query.set('size', String(size));
    const answer = await apiFetch<unknown>(`/api/v1/qcli/jobs/executions?${query}`);
    const old = answer as { limit?: unknown } | null;
    if (!(old && typeof old.limit === 'number')) {
      const paged = isPaged(answer);
      if (paged || Array.isArray(answer) || Array.isArray((answer as { items?: unknown } | null)?.items)) {
        const byStatus = paged ? readByStatus(answer) : undefined;
        const result = pageOrSlice<JobRunDto>(answer, page, size, (a: { items?: JobRunDto[] } | null) => a?.items ?? []);
        // A server that counts per status knows `runStatus`; one that does not may have ignored it: check the rows it sent
        const wanted = params.runStatus?.map(s => s.toLowerCase()) ?? [];
        const ignored = paged && !byStatus && wanted.length > 0 && result.items.some(r => !wanted.includes(String(r.status).toLowerCase()));
        return { ...result, paged, ...(byStatus ? { byStatus } : {}), ...(ignored ? { runStatusIgnored: true as const } : {}) };
      }
      throw new ApiError(404, 'Not a run list');
    }
  }
  const { items, total } = await getJobRuns({ ...params, limit: size, offset: (page - 1) * size });
  return { items, total, paged: false };
}

/** The servers return at most this many runs per request. */
export const RUNS_PAGE_SIZE = 100;

export interface RecentRuns {
  runs: JobRunDto[];
  /** Runs the server has for the query; more than `runs.length` when `max` cut the list. */
  total: number;
}

/**
 * The newest runs for the query, page by page, at most `max` of them: enough to chart a range without asking the
 * server for every run of a busy scheduler.
 */
export async function getRecentRuns(params: Omit<JobRunsParams, 'limit' | 'offset'>, max = 1000): Promise<RecentRuns> {
  const runs: JobRunDto[] = [];
  let total = 0;
  while (runs.length < max) {
    const limit = Math.min(RUNS_PAGE_SIZE, max - runs.length);
    const page = await getJobRuns({ ...params, limit, offset: runs.length });
    if (!Array.isArray(page?.items)) throw new ApiError(404, 'Not a run list');
    total = page.total;
    runs.push(...page.items);
    if (page.items.length < limit || runs.length >= total) break;
  }
  return { runs, total: Math.max(total, runs.length) };
}

/** Whether the job offers an action: servers whose jobs run elsewhere may offer only some (`actions`). */
export function offers(job: Pick<JobDto, 'actions'> | null | undefined, action: string): boolean {
  return !job?.actions || job.actions.includes(action);
}

/**
 * A job's interval or timeout as a short duration: servers send milliseconds (.NET) or a duration string such as
 * "30s" (Node, Python), which is shown as it is.
 */
export function formatSpan(value: number | string | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') return value;
  if (!Number.isFinite(value) || value < 0) return null;
  const units: [number, string][] = [[86_400_000, 'd'], [3_600_000, 'h'], [60_000, 'm'], [1000, 's']];
  for (const [size, unit] of units) {
    if (value >= size && value % size === 0) return `${value / size}${unit}`;
  }
  return value >= 1000 ? `${(value / 1000).toFixed(1)}s` : `${value}ms`;
}

/** A property bag as short `key=value` pairs (objects as JSON). */
export function formatProperties(properties: Record<string, unknown> | null | undefined): string[] {
  if (!properties) return [];
  return Object.entries(properties).map(([key, value]) =>
    `${key}=${value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value)}`,
  );
}
