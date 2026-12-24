import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from './Link';
import { useNavigate, useSearchParams } from './router';
import { getAllJobs, getJob, getJobFacetsWithAll, getJobsCount, getJobsPage, type JobFacetsQuery, type JobsPageQuery, triggerJob, pauseJob, resumeJob, stopJob, cancelJob, deleteJobRun, getJobRunsPage, offers, formatSpan } from './api';
import type { JobDto, JobRunDto } from './types';
import { useI18n } from './i18n';
import { JOB_STATUSES, JOB_TRIGGER_TYPES } from './messages';
import {
  JOB_STATUS_FILTERS, OUTCOMES, OUTCOME_COLORS, RUN_RANGES, countByStatus, filterJobs, insightsFromRuns, jobGroups, jobTags,
  outcomeOf, runningSummary, shortDuration, type JobStatusFilter, type Outcome, type RunRange,
} from './jobInsights';
import { useJobRuns } from './useJobRuns';
import { useJobStats } from './useJobStats';
import { useJobAnnouncements } from './useJobFilterSupport';
import RunDetailsModal from './RunDetailsModal';
import JobTags from './JobTags';
import PruneStatus from './PruneStatus';
import RunStrip from './RunStrip';
import RuntimeJobActions from './definitions/RuntimeJobActions';
import OriginKindBadges from './definitions/OriginKindBadges';
import JobActionGroup from './JobActionGroup';
import type { JobAction } from './jobActions';
import { tagStyle } from '@qodalis/console-kit';
import { PRUNE_JOB_ID, findPruneJob } from './retention';
import { JOBS_TABS, activeFilterCount, parseJobsTab, runsPageQuery, statsJobsQuery, wideScreen } from './jobsView';
import { runsRequest, useRunsPage } from './useRunsPage';
import { EmptyState, ErrorState, errorText, Skeleton, SkeletonGroup, SkeletonChartCard, SkeletonStatCards, SkeletonTable, useQueryPaging, useClampPage, API_PAGE_SIZES, MultiSelect, Select, DeleteIcon, DetailsIcon, RunAgainIcon, useConfirm, ParametersDialog, clampPage, JOB_STATE_RELOAD_DELAY, useLiveReload, useAsync, useConsole, PageHeader, Badge, DataTable, StatCard, ButtonGroup, Pagination } from '@qodalis/console-kit';
import { SearchBox, useStoredState } from '@qodalis/console-kit';
import type { RunSummary } from './runDetails';
import { ColumnChart, type Column, ChartCard, ChartLegend, spreadTicks } from '@qodalis/console-kit';

type KnownJobStatus = (typeof JOB_STATUSES)[number];
const isKnownStatus = (status: string): status is KnownJobStatus => (JOB_STATUSES as readonly string[]).includes(status);

/** Runs of every job (the filters apply in the page, so changing them needs no reload). */
const ALL_JOBS = {};
/** Squares in a job's "last runs" strip. */
const STRIP_RUNS = 12;

function jobStatusVariant(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  switch (status) {
    case 'active':
    case 'running':
      return 'success';
    case 'paused':
      return 'warning';
    case 'stopped':
    case 'failed':
      return 'error';
    case 'scheduled':
      return 'info';
    default:
      return 'neutral';
  }
}

const OUTCOME_VARIANT: Record<Outcome, 'success' | 'error' | 'neutral' | 'info'> = {
  succeeded: 'success',
  failed: 'error',
  cancelled: 'neutral',
  running: 'info',
};

/** The filters that start the list over from its first page. */
const FILTER_PARAMS = ['q', 'status', 'group', 'tag'];
/** The runs tab's own filters and page: a change of any of them starts its list over. */
const RUNS_RESET_PARAMS = [...FILTER_PARAMS, 'range', 'result', 'at'];

const KEY_SEPARATOR = '\u0000';

/** The request a key of the facets stands for (search, status, tags, group). */
function facetQueryOf(key: string): JobFacetsQuery {
  const [q, status, tagKey, group] = key.split(KEY_SEPARATOR);
  return { q, status, tags: tagKey ? tagKey.split('\n') : [], group };
}

/** The request a key of the jobs table stands for (search, status, tags, group, page, size). */
function pageQueryOf(key: string): JobsPageQuery {
  const [q, status, tagKey, group, page, size] = key.split(KEY_SEPARATOR);
  return { q, status, tags: tagKey ? tagKey.split('\n') : [], group, page: Number(page), size: Number(size) };
}

const isRange = (value: string | null): value is RunRange => RUN_RANGES.includes(value as RunRange);
const isStatusFilter = (value: string | null): value is JobStatusFilter => JOB_STATUS_FILTERS.includes(value as JobStatusFilter);
const isOutcome = (value: string | null): value is Outcome => OUTCOMES.includes(value as Outcome);

export default function JobsPage() {
  const navigate = useNavigate();
  const { t, formatDate, formatRelative, formatNumber } = useI18n();
  const { confirm, dialog } = useConfirm();
  // Every job, loaded only where nothing smaller answers (see `needFull` below); the table asks the server for its page
  const [jobs, setJobs] = useState<JobDto[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [detailsRun, setDetailsRun] = useState<RunSummary | null>(null);
  /** The job action waiting for the server: its segment spins and the job's other actions wait. */
  const [pendingAction, setPendingAction] = useState<{ jobId: string; action: JobAction } | null>(null);
  const { onServerEvent: subscribe, hasPermission } = useConsole();
  const canManage = hasPermission('jobs:manage');
  const canEdit = hasPermission('jobs:edit');

  // Filters live in the URL, so a filtered view can be reloaded, shared and navigated back to
  const [params, setParams] = useSearchParams();
  const search = params.get('q') ?? '';
  const status = isStatusFilter(params.get('status')) ? params.get('status') as JobStatusFilter : 'all';
  const group = params.get('group') ?? '';
  // A stable list while the URL's tags stay the same
  const tagKey = params.getAll('tag').filter(Boolean).join('\n');
  const selectedTags = useMemo(() => (tagKey ? tagKey.split('\n') : []), [tagKey]);
  const range = isRange(params.get('range')) ? params.get('range') as RunRange : '24h';
  const outcome = isOutcome(params.get('result')) ? params.get('result') as Outcome : null;
  const windowStart = Number(params.get('at')) || null;
  const tab = parseJobsTab(params.get('tab'));

  const setParam = (name: string, value: string | null) => {
    setParams(prev => {
      const next = new URLSearchParams(prev);
      if (value) next.set(name, value);
      else next.delete(name);
      // A picked column belongs to the range it was picked in
      if (name === 'range') next.delete('at');
      // A new filter starts the list over
      if (FILTER_PARAMS.includes(name)) next.delete('page');
      if (RUNS_RESET_PARAMS.includes(name)) next.delete('runpage');
      return next;
    }, { replace: true });
  };
  /** The tags of the filter; a job must have every selected tag. */
  const setTags = (picked: string[]) => setParams(prev => {
    const next = new URLSearchParams(prev);
    next.delete('tag');
    picked.forEach(tag => next.append('tag', tag));
    next.delete('page');
    next.delete('runpage');
    return next;
  }, { replace: true });
  // Open or folded, remembered per viewer; folded by default on small screens
  const [filtersOpen, setFiltersOpen] = useStoredState('qcli_admin_jobs_filters_open', v => (v === 'true' ? true : v === 'false' ? false : null), wideScreen);
  const filtersSet = !!search || status !== 'all' || !!group || selectedTags.length > 0;
  const clearFilters = () => setParams(prev => {
    const next = new URLSearchParams(prev);
    [...FILTER_PARAMS, 'page', 'runpage'].forEach(name => next.delete(name));
    return next;
  }, { replace: true });

  /** Status the live events brought for the rows of the page, until the page is loaded again. */
  const [patches, setPatches] = useState<Record<string, string>>({});

  // Paused, resumed and stopped carry the job's new status: show it at once, before the reload below
  useEffect(() => {
    const unsub = subscribe('job:*', (event) => {
      const jobId = event.jobId as string | undefined;
      const status = event.status as string | undefined;
      if (jobId && status) {
        setJobs(prev => prev.map(j => j.id === jobId ? { ...j, status } : j));
        setPatches(prev => ({ ...prev, [jobId]: status }));
      }
    });
    return unsub;
  }, [subscribe]);
  // The table's page: the server filters and pages by name; page and size are kept in the URL
  const jobsPaging = useQueryPaging();
  // The request is read back from its key, so the hook's closure holds one string
  const pageKey = [search, status, tagKey, group, jobsPaging.page + 1, jobsPaging.pageSize].join(KEY_SEPARATOR);
  const { data: jobsList, loading, error: pageError, refetch: refetchPage, refresh: refreshPage } = useAsync(
    () => getJobsPage(pageQueryOf(pageKey)),
    [pageKey],
  );
  useClampPage(jobsPaging, jobsList?.total);

  // The filters' choices and counts for the current search and filters, from the server (`/jobs/facets`)
  const facetKey = [search, status, tagKey, group].join(KEY_SEPARATOR);
  // Whether the server has the facets: unknown until the first answer, then kept (a server without them is not asked again)
  const [facetsKnown, setFacetsKnown] = useState<boolean | null>(null);
  const noFacets = useRef(false);
  useEffect(() => { noFacets.current = facetsKnown === false; }, [facetsKnown]);
  const { data: facets, loading: facetsLoading, error: facetsError, refetch: refetchFacets, refresh: refreshFacets } = useAsync(
    () => (noFacets.current ? Promise.resolve(null) : getJobFacetsWithAll(facetQueryOf(facetKey))),
    [facetKey],
  );
  if (!facetsLoading && facetsKnown !== (facets !== null) && !facetsError) setFacetsKnown(facets !== null);
  const facetsMode = facetsKnown === true;
  const announced = useJobAnnouncements();
  const serverFilters = announced === null ? null : announced.filters;
  const announcesRunStatus = announced?.runStatus === true;
  const announcesJobState = announced?.jobState === true;
  const [statsFallback, setStatsFallback] = useState(false);
  // Every job is needed by servers without facets, by the runs view of servers that do not page the runs (per-job
  // actions, filters by job) and by the run numbers counted in the page; otherwise the page, the counts and the choices come from the server's answers
  // (a failing facets request is an error to show, not a reason to load every job: only a 404/405 sets `facetsKnown` to false)
  // The runs tab does not need them when the server pages the runs and applies the job filters: the rows carry their job's
  // name, a job is fetched when an action needs it, and the filters go to the server
  const [runsLegacy, setRunsLegacy] = useState(false);
  // A paged server that ignored `runStatus`: the result goes as `status` again (and the jobs load where that cannot)
  const [runStatusIgnored, setRunStatusIgnored] = useState(false);
  const pagedRunsQuery = useMemo(
    () => (serverFilters === true && !runsLegacy
      ? runsPageQuery({ filters: { search, status, group, tags: [...selectedTags] }, jobIds: [], outcome, windowPicked: windowStart !== null, serverFilters: true, paged: true, runStatus: announcesRunStatus && !runStatusIgnored, jobState: announcesJobState })
      : null),
    [serverFilters, announcesRunStatus, announcesJobState, runsLegacy, runStatusIgnored, search, status, group, selectedTags, outcome, windowStart],
  );
  const needFull = facetsKnown !== null && serverFilters !== null
    && (!facetsMode || (tab === 'runs' && pagedRunsQuery === null) || !serverFilters || statsFallback);
  const { data, error: allError, refetch: refetchAll, refresh: refreshAll } = useAsync(
    () => (needFull ? getAllJobs() : Promise.resolve<JobDto[]>([])),
    [needFull],
  );
  // A (re)fetched list replaces the WebSocket-updated one
  const [jobsFor, setJobsFor] = useState(data);
  if (jobsFor !== data) {
    setJobsFor(data);
    if (data) setJobs(data);
  }
  const [patchesFor, setPatchesFor] = useState(jobsList);
  if (patchesFor !== jobsList) {
    setPatchesFor(jobsList);
    setPatches({});
  }
  // The built-in prune job, for its status line: asked for by id when the jobs are not all loaded
  const { data: prunePicked, refresh: refreshPrune } = useAsync(
    async () => {
      if (!facetsMode || needFull) return null;
      // A search by name, not a GET by id: a server without this job answers an empty page instead of a 404
      const page = await getJobsPage({ page: 1, size: 20, q: PRUNE_JOB_ID }).catch(() => null);
      return page?.items.find(job => job.id === PRUNE_JOB_ID) ?? null;
    },
    [facetsMode, needFull],
  );
  // Jobs in all, for the subtitle (the facets count the filtered ones)
  const { data: jobsCount, refresh: refreshCount } = useAsync(() => (facetsMode ? getJobsCount() : Promise.resolve(null)), [facetsMode]);
  const error = pageError ?? allError ?? facetsError;
  const refetch = () => { refetchAll(); refetchPage(); refetchFacets(); };
  // Any job event can change the list (next run, current run, options); the runs and stats reload themselves
  useLiveReload('job:*', () => { refreshAll(); refreshPage(); refreshFacets(); refreshPrune(); refreshCount(); }, { delay: JOB_STATE_RELOAD_DELAY });

  const runsResult = useJobRuns(ALL_JOBS, range);
  const runsReady = runsResult.state === 'ready' ? runsResult : null;

  const filteredJobs = useMemo(
    () => filterJobs(jobs, { search, status, group, tags: selectedTags }),
    [jobs, search, status, group, selectedTags],
  );
  const groups = useMemo(() => {
    if (!facetsMode) return jobGroups(jobs);
    const names = (facets?.groups ?? []).map(g => g.group);
    return group && !names.some(n => n.toLowerCase() === group.toLowerCase()) ? [...names, group] : names;
  }, [facetsMode, facets, jobs, group]);
  // Tags of the jobs plus the selected ones (a tag no job has any more stays removable)
  const tags = useMemo(() => {
    const all = facetsMode ? (facets?.tags ?? []).map(f => f.tag) : jobTags(jobs);
    const missing = selectedTags.filter(s => !all.some(t => t.toLowerCase() === s.toLowerCase()));
    return [...all, ...missing];
  }, [facetsMode, facets, jobs, selectedTags]);
  const isTagSelected = (tag: string) => selectedTags.some(s => s.toLowerCase() === tag.toLowerCase());
  const statusCounts = useMemo(
    () => (facets ? { all: facets.all, ...facets.byStatus } as Record<JobStatusFilter, number> : countByStatus(jobs)),
    [facets, jobs],
  );
  const totalJobs = facetsMode ? jobsCount ?? 0 : jobs.length;

  // Runs of the jobs shown: the filters scope the stats, the chart and the run list alike
  const runs = useMemo(() => {
    if (!runsReady) return [];
    if (!filtersSet) return runsReady.runs;
    const shown = new Set(filteredJobs.map(j => j.id));
    return runsReady.runs.filter(run => shown.has(run.jobId));
  }, [runsReady, filtersSet, filteredJobs]);

  // Exact numbers from the server when it counts them (1.0.0-beta.19), otherwise counted from the loaded runs
  const allLoaded = needFull && data !== null;
  const statsResult = useJobStats(range, useMemo(
    () => {
      // The server applies the filters and the facets know how many jobs match: no job ids needed
      if (facetsMode && !allLoaded && serverFilters && facets) {
        if (!filtersSet) return null;
        return facets.total === 0 ? [] : { filter: { search, status, tags: selectedTags, group } };
      }
      return statsJobsQuery(filtersSet, filteredJobs.map(j => j.id), jobs.length, serverFilters ? { search, status, tags: selectedTags, group } : undefined);
    },
    [facetsMode, allLoaded, facets, filtersSet, filteredJobs, jobs.length, serverFilters, search, status, selectedTags, group],
  ));
  const statsUnavailable = statsResult.state === 'unavailable' || statsResult.state === 'error';
  if (statsUnavailable !== statsFallback) setStatsFallback(statsUnavailable);
  const fromServer = statsResult.state === 'ready' ? statsResult.insights : null;
  const fromRuns = useMemo(
    () => (statsResult.state !== 'ready' && statsResult.state !== 'loading' && runsReady && (!facetsMode || allLoaded) ? insightsFromRuns(runs, range, runsReady.loadedAt) : null),
    [statsResult.state, runsReady, runs, range, facetsMode, allLoaded],
  );
  const insights = fromServer ?? fromRuns;
  // The run numbers are on their way (not on servers without runs, nor after a failure)
  const statsPending = !insights && (runsResult.state === 'loading'
    || (statsResult.state === 'loading' && runsResult.state !== 'unavailable' && runsResult.state !== 'error'));
  const stats = insights?.stats;
  const buckets = insights?.buckets ?? [];

  const selectedBucket = windowStart !== null ? buckets.find(b => b.start === windowStart) ?? null : null;
  const listedRuns = runs.filter(run => {
    if (outcome && outcomeOf(run.status) !== outcome) return false;
    if (!selectedBucket) return true;
    const time = Date.parse(run.startedAt);
    return time >= selectedBucket.start && time < selectedBucket.end;
  });

  // The run list is paged too (`runpage`, `runsize` in the URL; a new filter, range or result drops `runpage`)
  const runsPaging = useQueryPaging({ prefix: 'run' });
  // The server pages the run list when it can answer the view's query; otherwise the loaded runs are paged here
  const runsQuery = runsReady
    ? pagedRunsQuery ?? runsPageQuery({ filters: { search, status, group, tags: selectedTags }, jobIds: filteredJobs.map(j => j.id), outcome, windowPicked: windowStart !== null, serverFilters: serverFilters === true })
    : null;
  // A picked column is asked for with `since` and `until`; a column of another range (a stale link) shows every run
  const runsWindow = pagedRunsQuery && selectedBucket ? { start: selectedBucket.start, end: selectedBucket.end } : null;
  const runsPage = useRunsPage(runsQuery, range, runsPaging.page, runsPaging.pageSize, runsWindow);
  const serverRuns = runsPage.state === 'ready' ? runsPage : null;
  // A server that ignored `page`: from now on the runs are asked for by limit and offset, with every job loaded
  if (serverRuns && !serverRuns.paged && !runsLegacy) setRunsLegacy(true);
  if (serverRuns?.runStatusIgnored && !runStatusIgnored) setRunStatusIgnored(true);
  const runsTotal = runsQuery ? serverRuns?.total ?? null : listedRuns.length;
  // Runs deleted under the last page: step back onto the new last one
  useClampPage(runsPaging, runsReady ? runsTotal ?? undefined : undefined);
  // The rows of the page, with the status the live events brought since they were loaded
  const liveJobs = useMemo(() => new Map(jobs.map(j => [j.id, j])), [jobs]);
  const pageJobs = useMemo(() => (jobsList?.items ?? []).map(j => {
    const live = liveJobs.get(j.id) ?? j;
    return patches[j.id] ? { ...live, status: patches[j.id] } : live;
  }), [jobsList, liveJobs, patches]);

  function handleAction(e: React.MouseEvent, jobId: string, action: JobAction) {
    e.stopPropagation();
    if (action !== 'cancel') {
      void runAction(jobId, action);
      return;
    }
    void confirm({
      title: t('jobs.cancelRun'),
      message: t('jobs.cancelRunConfirm'),
      confirmLabel: t('jobs.cancelRun'),
      cancelLabel: t('jobs.keepRunning'),
      tone: 'danger',
      onConfirm: () => runAction(jobId, action),
    });
  }

  /** A job with parameters asks for them first (the dialog calls `runAction` again with the values). */
  const [asking, setAsking] = useState<JobDto | null>(null);

  async function runAction(jobId: string, action: JobAction, params?: Record<string, unknown>) {
    const job = jobOf(jobId);
    if (action === 'trigger' && !params && job?.params && job.params.length > 0) {
      setAsking(job);
      return;
    }
    setActionError(null);
    setPendingAction({ jobId, action });
    try {
      if (action === 'cancel') await cancelJob(jobId);
      else if (action === 'trigger') await triggerJob(jobId, params);
      else if (action === 'pause') await pauseJob(jobId);
      else if (action === 'resume') await resumeJob(jobId);
      else if (action === 'stop') await stopJob(jobId);
      refetch();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('jobs.actionFailed'));
    } finally {
      setPendingAction(null);
    }
  }

  const pruneJob = useMemo(() => findPruneJob(jobs) ?? prunePicked, [jobs, prunePicked]);
  const statusLabel = (status: string) => (isKnownStatus(status) ? t(`jobs.status_${status}`) : status);
  const triggerLabel = (type: string) => ((JOB_TRIGGER_TYPES as readonly string[]).includes(type) ? t(`jobs.trigger_${type as (typeof JOB_TRIGGER_TYPES)[number]}`) : type);
  // Jobs fetched for a run's action, once each (the runs tab of a paged server loads no job list)
  const jobFetches = useRef(new Map<string, Promise<JobDto | null>>());
  const [fetchedJobs, setFetchedJobs] = useState<Record<string, JobDto | null>>({});
  const jobOf = (jobId: string): JobDto | null | undefined => jobs.find(j => j.id === jobId) ?? fetchedJobs[jobId];
  async function ensureJob(jobId: string): Promise<JobDto | null | undefined> {
    const known = jobOf(jobId);
    if (known !== undefined || allLoaded) return known;
    let pending = jobFetches.current.get(jobId);
    if (!pending) {
      pending = getJob(jobId)
        .then(job => (job && !Array.isArray(job) && job.id === jobId ? job : null), () => null)
        .then(job => { setFetchedJobs(prev => ({ ...prev, [jobId]: job })); return job; });
      jobFetches.current.set(jobId, pending);
    }
    return pending;
  }
  const canDelete = (run: JobRunDto) => run.status !== 'running' && offers(jobOf(run.jobId), 'delete-runs');
  const canRunAgain = (run: JobRunDto) => outcomeOf(run.status) === 'failed' && offers(jobOf(run.jobId), 'trigger');

  function reloadRuns() {
    runsResult.reload();
    statsResult.reload();
    refetch();
  }

  /** The run whose job is being triggered again (its segment spins). */
  const [rerunning, setRerunning] = useState<string | null>(null);

  async function handleRunAgain(e: React.MouseEvent, run: JobRunDto) {
    e.stopPropagation();
    setActionError(null);
    setNotice(null);
    setRerunning(run.id);
    try {
      const target = await ensureJob(run.jobId);
      if (!offers(target, 'trigger')) throw new Error(t('jobs.actionFailed'));
      if (target?.params && target.params.length > 0) {
        setAsking(target);
        return;
      }
      await triggerJob(run.jobId);
      setNotice(t('jobs.runAgainStarted', { job: run.jobName || run.jobId }));
      refetch();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('jobs.actionFailed'));
    } finally {
      setRerunning(null);
    }
  }

  /** Deletes the given runs one by one (any job), stopping at the first refusal. */
  async function deleteRuns(toDelete: JobRunDto[]) {
    setActionError(null);
    setNotice(null);
    setDeleting(true);
    let deleted = 0;
    try {
      for (const run of toDelete) {
        if (!offers(await ensureJob(run.jobId), 'delete-runs')) throw new Error(t('jobs.actionFailed'));
        await deleteJobRun(run.jobId, run.id);
        deleted++;
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('jobs.actionFailed'));
    } finally {
      setDeleting(false);
      if (deleted > 0) setNotice(t('jobs.deletedRuns', { count: deleted }));
      reloadRuns();
    }
  }

  /** The most runs "delete listed" collects from the server at once. */
  const MAX_DELETE_LISTED = 5000;
  /**
   * Deletes every run matching the tab's filters, not only the page shown: the matching runs are paged through
   * (100 at a time, at most `MAX_DELETE_LISTED`), then deleted as the listed ones are.
   */
  async function deleteMatching() {
    if (!runsQuery) return;
    setActionError(null);
    setNotice(null);
    setDeleting(true);
    let collected: JobRunDto[];
    try {
      const params = runsRequest(runsQuery, range, runsWindow);
      const found: JobRunDto[] = [];
      let total = Infinity;
      for (let page = 1; found.length < Math.min(total, MAX_DELETE_LISTED); page++) {
        const answer = await getJobRunsPage(params, page, 100, runsLegacy);
        total = answer.total;
        if (answer.items.length === 0) break;
        found.push(...answer.items);
      }
      collected = found.slice(0, MAX_DELETE_LISTED).filter(run => run.status !== 'running');
      // A job that does not allow deleting its runs keeps them
      const allowed = new Map<string, boolean>();
      for (const run of collected) {
        if (!allowed.has(run.jobId)) allowed.set(run.jobId, offers(await ensureJob(run.jobId), 'delete-runs'));
      }
      collected = collected.filter(run => allowed.get(run.jobId));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('jobs.actionFailed'));
      setDeleting(false);
      return;
    }
    setDeleting(false);
    await deleteRuns(collected);
  }

  function handleDeleteRun(e: React.MouseEvent, run: JobRunDto) {
    e.stopPropagation();
    void confirm({
      title: t('jobs.deleteRunTitle'),
      message: t('jobs.deleteRunConfirm'),
      confirmLabel: t('jobs.deleteRun'),
      tone: 'danger',
      onConfirm: () => deleteRuns([run]),
    });
  }
  const percent = (value: number | null) => (value === null ? '—' : formatNumber(value, { style: 'percent', maximumFractionDigits: 1 }));

  // Column times: hours and minutes within a day, the date as well over a week
  const tickLabel = (time: number) => formatDate(time, range === '7d'
    ? { weekday: 'short', hour: '2-digit' }
    : { hour: '2-digit', minute: '2-digit' });
  const windowLabel = (start: number, end: number) =>
    `${formatDate(start, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} – ${formatDate(end, { hour: '2-digit', minute: '2-digit' })}`;

  const chartColumns: Column[] = buckets.map(bucket => ({
    key: String(bucket.start),
    segments: OUTCOMES.map(o => ({ key: o, value: bucket.counts[o], color: OUTCOME_COLORS[o] })),
    title: windowLabel(bucket.start, bucket.end),
    rows: OUTCOMES.filter(o => bucket.counts[o] > 0 || o === 'succeeded' || o === 'failed').map(o => ({
      label: t(`jobs.outcome_${o}`), value: formatNumber(bucket.counts[o]), color: OUTCOME_COLORS[o],
    })),
    ariaLabel: t('jobs.columnAria', { time: windowLabel(bucket.start, bucket.end), total: bucket.total, failed: bucket.counts.failed }),
  }));

  function renderRunTime(iso: string | null) {
    if (!iso) return <span className="text-xs text-muted">—</span>;
    return <span className="text-xs text-muted" title={formatDate(iso)}>{formatRelative(iso)}</span>;
  }

  /** The job's last runs as small squares, oldest first, with its success rate in the range. */
  function renderStrip(job: JobDto) {
    // The runs are on their way: placeholder bars the size of the strip, so the column does not jump
    if (statsPending) {
      return (
        <SkeletonGroup label={t('jobs.lastRuns')} className="flex items-center gap-2">
          <span className="flex items-end">
            {Array.from({ length: STRIP_RUNS }, (_, i) => <span key={i} className="px-px py-1"><Skeleton className="block w-1.5 h-3.5 rounded-sm" /></span>)}
          </span>
          <Skeleton className="h-3 w-8" />
        </SkeletonGroup>
      );
    }
    const summary = insights?.jobs.get(job.id);
    const recent = (summary?.recent ?? []).slice(0, STRIP_RUNS).reverse();
    if (!summary || recent.length === 0) return <span className="text-xs text-subtle">—</span>;
    const rate = summary.successRate;
    return (
      <div className="flex items-center gap-2">
        <RunStrip jobId={job.id} runs={recent} />
        <span className="text-xs text-muted tabular-nums">{percent(rate)}</span>
      </div>
    );
  }

  const columns = [
    {
      key: 'name',
      header: t('jobs.name'),
      sortValue: (job: JobDto) => job.name,
      render: (job: JobDto) => (
        <div>
          <div className="text-text font-medium">{job.name}</div>
          <OriginKindBadges job={job} />
          {job.description && <div className="text-xs text-subtle mt-0.5">{job.description}</div>}
          {job.tags && job.tags.length > 0 && <JobTags tags={job.tags} max={3} label={t('jobs.tags')} title={t('jobs.tagsOf', { name: job.name })} />}
        </div>
      ),
    },
    {
      key: 'group',
      header: t('jobs.group'),
      sortValue: (job: JobDto) => job.group,
      render: (job: JobDto) => <span className="text-muted text-xs">{job.group || '—'}</span>,
    },
    {
      key: 'status',
      header: t('jobs.status'),
      sortValue: (job: JobDto) => job.status,
      render: (job: JobDto) => {
        const running = runningSummary(job);
        return (
          <div className="flex flex-col items-start gap-0.5">
            <Badge variant={jobStatusVariant(job.status)} dot>{statusLabel(job.status)}</Badge>
            {running && <span className="text-[11px] text-muted whitespace-nowrap">{t(running.key, running.params)}</span>}
          </div>
        );
      },
    },
    // Also while the runs load (placeholder bars), so the column does not appear later and shift the table
    ...(insights || statsPending ? [{
      key: 'lastRuns',
      header: t('jobs.lastRuns'),
      render: renderStrip,
      sortValue: (job: JobDto) => insights?.jobs.get(job.id)?.successRate,
    }] : []),
    {
      key: 'schedule',
      header: t('jobs.schedule'),
      render: (job: JobDto) => (
        <span className="text-xs font-mono text-muted">{job.schedule ?? (formatSpan(job.interval) ? t('jobs.every', { interval: formatSpan(job.interval)! }) : '—')}</span>
      ),
    },
    {
      key: 'lastRun',
      header: t('jobs.lastRun'),
      sortValue: (job: JobDto) => (job.lastRunAt ? Date.parse(job.lastRunAt) : null),
      render: (job: JobDto) => renderRunTime(job.lastRunAt),
    },
    {
      key: 'nextRun',
      header: t('jobs.nextRun'),
      sortValue: (job: JobDto) => (job.nextRunAt ? Date.parse(job.nextRunAt) : null),
      render: (job: JobDto) => renderRunTime(job.nextRunAt),
    },
    {
      key: 'actions',
      header: '',
      render: (job: JobDto) => (
        <div onClick={e => e.stopPropagation()}>
          <JobActionGroup
            job={job}
            onAction={(action, e) => handleAction(e, job.id, action)}
            pending={pendingAction?.jobId === job.id ? pendingAction.action : null}
            labels="xl"
          />
          {(canManage || canEdit) && job.origin === 'ui' && <div className="mt-1"><RuntimeJobActions job={job} onChanged={refetch} /></div>}
        </div>
      ),
    },
  ];

  const runColumns = [
    {
      key: 'job',
      header: t('jobs.job'),
      sortValue: (run: JobRunDto) => run.jobName || run.jobId,
      render: (run: JobRunDto) => (
        <Link to={`/${encodeURIComponent(run.jobId)}`} onClick={e => e.stopPropagation()} className="text-text hover:text-accent">
          {run.jobName || run.jobId}
        </Link>
      ),
    },
    {
      key: 'result',
      header: t('jobs.status'),
      render: (run: JobRunDto) => (
        <Badge variant={OUTCOME_VARIANT[outcomeOf(run.status)]} dot>{statusLabel(run.status)}</Badge>
      ),
    },
    {
      key: 'started',
      header: t('jobs.started'),
      sortValue: (run: JobRunDto) => Date.parse(run.startedAt),
      render: (run: JobRunDto) => renderRunTime(run.startedAt),
    },
    {
      key: 'duration',
      header: t('jobs.duration'),
      sortValue: (run: JobRunDto) => run.duration,
      render: (run: JobRunDto) => <span className="text-xs font-mono text-muted">{shortDuration(run.duration)}</span>,
    },
    {
      key: 'error',
      header: t('jobs.errorColumn'),
      render: (run: JobRunDto) => run.error
        ? (
          <button
            onClick={e => { e.stopPropagation(); setDetailsRun(run); }}
            title={t('jobs.runShowError')}
            className="text-xs text-error truncate max-w-[320px] block text-left hover:underline"
          >
            {run.error}
          </button>
        )
        : <span className="text-subtle">—</span>,
    },
    {
      key: 'actions',
      header: '',
      render: (run: JobRunDto) => (
        <div className="flex justify-end" onClick={e => e.stopPropagation()}>
          <ButtonGroup
            label={t('components.rowActions', { name: `${run.jobName || run.jobId} ${formatDate(run.startedAt)}` })}
            labels="xl"
            items={[
              { key: 'details', label: t('jobs.runDetails'), icon: <DetailsIcon />, onClick: () => setDetailsRun(run) },
              ...(canRunAgain(run) ? [{
                key: 'again', label: t('jobs.runAgain'), icon: <RunAgainIcon />, tone: 'primary' as const,
                loading: rerunning === run.id, onClick: (e: React.MouseEvent) => void handleRunAgain(e, run),
              }] : []),
              ...(canDelete(run) ? [{
                key: 'delete', label: t('jobs.deleteRun'), icon: <DeleteIcon />, tone: 'danger' as const,
                disabled: deleting, onClick: (e: React.MouseEvent) => handleDeleteRun(e, run),
              }] : []),
            ]}
          />
        </div>
      ),
    },
  ];
  // Without the job list the loaded runs cannot be narrowed by the filters: the rows of the page are the ones listed
  const jobsMissing = filtersSet && !allLoaded;
  const deletableListed = listedRuns.filter(canDelete);
  // Without the job list the filters are the server's: every run matching them is deleted, not the rows of the page
  const deleteAllMatching = jobsMissing && serverRuns !== null && runsQuery !== null;
  const deleteCount = deleteAllMatching ? (outcome === 'running' ? 0 : serverRuns.total) : deletableListed.length;

  // Counted from loaded runs, and not all of them could be loaded
  const filterCount = activeFilterCount({ search, status, group, tags: selectedTags, range });
  const truncated = !fromServer && runsReady && runsReady.total > runsReady.runs.length;
  const listTruncated = runsReady && runsReady.total > runsReady.runs.length;
  // Runs per result for the status buttons: only when every run of the view is loaded, so the numbers are whole
  const serverByStatus = pagedRunsQuery && runsQuery === pagedRunsQuery ? serverRuns?.byStatus : undefined;
  const outcomeCounts = useMemo(() => {
    // The server counts the runs per status for the same filters but the result: every status of an outcome adds up
    if (serverByStatus) {
      const counts: Record<'all' | Outcome, number> = { all: 0, succeeded: 0, failed: 0, cancelled: 0, running: 0 };
      for (const [status, n] of Object.entries(serverByStatus)) {
        counts[outcomeOf(status)] += n;
        counts.all += n;
      }
      return counts;
    }
    if (!runsReady || listTruncated || jobsMissing) return null;
    const inWindow = selectedBucket
      ? runs.filter(r => { const time = Date.parse(r.startedAt); return time >= selectedBucket.start && time < selectedBucket.end; })
      : runs;
    const counts: Record<'all' | Outcome, number> = { all: inWindow.length, succeeded: 0, failed: 0, cancelled: 0, running: 0 };
    for (const r of inWindow) counts[outcomeOf(r.status)]++;
    return counts;
  }, [serverByStatus, runsReady, listTruncated, jobsMissing, runs, selectedBucket]);

  return (
    <div>
      <PageHeader
        title={t('nav.jobs')}
        subtitle={totalJobs ? t('jobs.subtitle', { count: totalJobs }) : t('jobs.subtitleEmpty')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <button
                onClick={() => navigate('/new')}
                className="px-3 py-1.5 text-xs font-medium bg-primary hover:bg-primary-hover text-on-primary rounded-lg transition-colors"
              >
                {t('definitions.newJob')}
              </button>
            )}
            <button
              onClick={() => { refetch(); runsResult.reload(); statsResult.reload(); }}
              className="px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors"
            >
              {t('common.refresh')}
            </button>
          </div>
        }
      />
      <div className="p-4 sm:p-6 space-y-5">
        {/* Filters: one row, scoping everything below; they fold away to a button with the number set */}
        <div className="flex items-center gap-3 flex-wrap">
          <button
            onClick={() => setFiltersOpen(!filtersOpen)}
            aria-expanded={filtersOpen}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border transition-colors ${
              filterCount > 0 ? 'bg-primary/20 text-accent border-primary/40' : 'bg-surface/75 text-muted border-border hover:text-text'
            }`}
          >
            <span aria-hidden className="text-[9px]">{filtersOpen ? '▼' : '▶'}</span>
            {t('jobs.filters')}
            {filterCount > 0 && <span className="tabular-nums" aria-label={t('jobs.filtersActive', { count: filterCount })}>({filterCount})</span>}
          </button>
          {filtersOpen && (
            <>
              <SearchBox value={search} onApply={v => setParam('q', v || null)} label={t('jobs.searchJobs')} inputClassName="!text-xs !rounded-lg !border-field-border" />
              <div className="flex items-center gap-1 flex-wrap" role="group" aria-label={t('jobs.status')}>
                {/* Every status, also those no job has right now (dimmed), so the filter is always there to see */}
                {JOB_STATUS_FILTERS.map(s => (
                  <button
                    key={s}
                    onClick={() => setParam('status', s === 'all' ? null : s)}
                    aria-pressed={status === s}
                    className={`px-2.5 py-1 text-xs rounded-lg border transition-colors ${
                      status === s
                        ? 'bg-primary/20 text-accent border-primary/40'
                        : `bg-surface/75 text-muted border-border hover:text-text ${s !== 'all' && statusCounts[s] === 0 ? 'opacity-60' : ''}`
                    }`}
                  >
                    {t(`jobs.statusFilter_${s}`)} <span className="tabular-nums text-subtle">{statusCounts[s]}</span>
                  </button>
                ))}
              </div>
              {tags.length > 0 && (
                <MultiSelect
                  label={t('jobs.filterByTag')}
                  placeholder={t('jobs.anyTag')}
                  options={tags.map(tag => ({
                    value: tag,
                    label: `#${tag}`,
                    icon: <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: tagStyle(tag, true).backgroundColor }} />,
                  }))}
                  value={tags.filter(isTagSelected)}
                  onChange={setTags}
                  clearable
                />
              )}
              {groups.length > 0 && (
                <Select
                  label={t('jobs.group')}
                  options={[{ value: '', label: t('jobs.allGroups') }, ...groups.map(g => ({ value: g, label: g }))]}
                  value={group}
                  onChange={g => setParam('group', g || null)}
                  onClear={group ? () => setParam('group', null) : undefined}
                />
              )}
              <Select
                label={t('jobs.range')}
                options={RUN_RANGES.map(r => ({ value: r, label: t(`jobs.range_${r}`) }))}
                value={range}
                onChange={r => setParam('range', r === '24h' ? null : r)}
              />
            </>
          )}
          {filtersSet && (
            <button onClick={clearFilters} className="text-xs text-accent hover:underline">{t('jobs.clearFilters')}</button>
          )}
        </div>

        {error && <ErrorState error={error} onRetry={refetch} />}
        {actionError && (
          <div className="text-error text-sm p-3 bg-error/10 border border-error/20 rounded-lg">
            {actionError}
          </div>
        )}
        {pruneJob && <PruneStatus job={pruneJob} statusLabel={statusLabel} />}

        {/* Run statistics: only on servers that list runs across jobs */}
        {runsResult.state === 'error' && <ErrorState title={t('jobs.runsError', { message: errorText(runsResult.message) })} onRetry={() => void runsResult.reload()} />}
        {statsResult.state === 'error' && <ErrorState title={t('jobs.statsError', { message: errorText(statsResult.message) })} />}
        {statsPending && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <SkeletonStatCards count={4} inRow />
          </div>
        )}
        {insights && stats && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label={t('jobs.runs')}
              value={formatNumber(stats.total)}
              sub={t('jobs.runsSub', { succeeded: formatNumber(stats.succeeded), failed: formatNumber(stats.failed) })}
            />
            <StatCard label={t('jobs.successRate')} value={percent(stats.successRate)} sub={t('jobs.successRateSub')} />
            <StatCard
              label={t('jobs.failedRuns')}
              value={formatNumber(stats.failed)}
              sub={insights.lastFailureAt ? t('jobs.lastFailure', { time: formatRelative(insights.lastFailureAt) }) : t('jobs.noFailures')}
              subColor={stats.failed > 0 ? 'text-error' : undefined}
            />
            <StatCard
              label={t('jobs.avgDuration')}
              value={shortDuration(stats.avgDuration)}
              sub={stats.p95Duration !== null ? t('jobs.durationSub', { p95: shortDuration(stats.p95Duration), max: shortDuration(stats.maxDuration) }) : undefined}
            />
          </div>
        )}

        {/* Jobs and their recent runs, one at a time */}
        <div role="tablist" aria-label={t('jobs.views')} className="flex items-center gap-1 border-b border-border">
          {JOBS_TABS.map(name => (
            <button
              key={name}
              role="tab"
              aria-selected={tab === name}
              onClick={() => setParam('tab', name === 'jobs' ? null : name)}
              className={`-mb-px px-3 py-2 text-sm border-b-2 transition-colors ${
                tab === name ? 'border-primary text-heading font-medium' : 'border-transparent text-muted hover:text-text'
              }`}
            >
              {name === 'jobs' ? t('nav.jobs') : t('jobs.recentRuns')}{' '}
              <span className="text-xs tabular-nums text-subtle">
                {name === 'jobs' ? (jobsList ? formatNumber(jobsList.total) : '') : runsTotal !== null ? formatNumber(runsTotal) : ''}
              </span>
            </button>
          ))}
        </div>

        {tab === 'jobs' && loading && !jobsList && <SkeletonTable rows={6} columns={columns.length} label={t('jobs.loadingJobs')} />}
        {tab === 'jobs' && jobsList && (
          jobsList.total === 0 && filtersSet ? (
            <EmptyState
              className="bg-surface border border-border rounded-xl"
              message={t('jobs.noMatches')}
              action={<button onClick={clearFilters} className="text-sm text-accent hover:underline">{t('jobs.clearFilters')}</button>}
            />
          ) : (
            <div>
              <DataTable
                columns={columns}
                data={pageJobs}
                keyExtractor={job => job.id}
                onRowClick={job => navigate(`/${job.id}`)}
              />
              <Pagination
                page={jobsPaging.page}
                pageSize={jobsPaging.pageSize}
                total={jobsList.total}
                onPage={jobsPaging.setPage}
                onPageSize={jobsPaging.setPageSize}
                sizes={API_PAGE_SIZES}
              />
            </div>
          )
        )}

        {tab === 'runs' && runsResult.state === 'unavailable' && <div className="text-xs text-subtle">{t('jobs.runsUnavailable')}</div>}
        {tab === 'runs' && statsPending && <SkeletonChartCard height={180} label={t('jobs.runsChart')} />}
        {tab === 'runs' && insights && stats && (
          <ChartCard
            title={t('jobs.runsChart')}
            note={<>
              {t(`jobs.chartNote_${range}`)}
              {truncated && runsReady && <> · {t('jobs.truncated', { shown: formatNumber(runsReady.runs.length), total: formatNumber(runsReady.total) })}</>}
            </>}
            legend={<ChartLegend items={OUTCOMES.map(o => ({ label: t(`jobs.outcome_${o}`), color: OUTCOME_COLORS[o], value: formatNumber(stats[o]) }))} />}
          >
            <ColumnChart
              columns={chartColumns}
              xTicks={spreadTicks(buckets.length, 6).map(i => ({ index: i, label: tickLabel(buckets[i].start) }))}
              formatValue={v => formatNumber(v, { notation: 'compact' })}
              integer
              selectedKey={selectedBucket ? String(selectedBucket.start) : null}
              onSelect={key => setParam('at', key)}
              stale={fromServer ? statsResult.reloading : runsResult.reloading}
              ariaLabel={t('jobs.runsChart')}
            />
          </ChartCard>
        )}

        {tab === 'runs' && runsReady && (
          <section>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-3">
                {selectedBucket && (
                  <span className="inline-flex items-center gap-2 text-xs text-muted bg-control rounded-lg px-2 py-1">
                    {windowLabel(selectedBucket.start, selectedBucket.end)}
                    <button onClick={() => setParam('at', null)} className="text-accent hover:underline">{t('jobs.clearWindow')}</button>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                {!runsQuery && listTruncated && (
                  <span className="text-xs text-subtle">{t('jobs.listLatest', { shown: formatNumber(runsReady.runs.length) })}</span>
                )}
                <div className="flex items-center gap-1 flex-wrap" role="group" aria-label={t('jobs.status')}>
                  {(['all', ...OUTCOMES] as const).map(o => {
                    const selected = o === 'all' ? !outcome : outcome === o;
                    return (
                      <button
                        key={o}
                        onClick={() => setParam('result', o === 'all' ? null : o)}
                        aria-pressed={selected}
                        className={`px-2.5 py-1 text-xs rounded-lg border transition-colors ${
                          selected
                            ? 'bg-primary/20 text-accent border-primary/40'
                            : `bg-surface/75 text-muted border-border hover:text-text ${outcomeCounts && o !== 'all' && outcomeCounts[o] === 0 ? 'opacity-60' : ''}`
                        }`}
                      >
                        {o === 'all' ? t('jobs.statusFilter_all') : t(`jobs.outcome_${o}`)}
                        {outcomeCounts && <> <span className="tabular-nums text-subtle">{outcomeCounts[o]}</span></>}
                      </button>
                    );
                  })}
                </div>
                {/* Only with a result or a column picked, so a click never clears every run of every job */}
                {(outcome || selectedBucket) && deleteCount > 0 && (
                  <button
                    onClick={() => {
                      if (deleteAllMatching) {
                        const capped = deleteCount > MAX_DELETE_LISTED;
                        void confirm({
                          title: t('jobs.deleteRunsTitle'),
                          message: capped
                            ? t('jobs.deleteListedCapped', { count: MAX_DELETE_LISTED, total: deleteCount })
                            : t('jobs.deleteListedConfirm', { count: deleteCount }),
                          confirmLabel: t('jobs.deleteListed', { count: Math.min(deleteCount, MAX_DELETE_LISTED) }),
                          tone: 'danger',
                          onConfirm: deleteMatching,
                        });
                        return;
                      }
                      const listed = deletableListed;
                      void confirm({
                        title: t('jobs.deleteRunsTitle'),
                        message: t('jobs.deleteListedConfirm', { count: listed.length }),
                        confirmLabel: t('jobs.deleteListed', { count: listed.length }),
                        tone: 'danger',
                        onConfirm: () => deleteRuns(listed),
                      });
                    }}
                    disabled={deleting}
                    className="px-3 py-1.5 text-xs bg-error/10 hover:bg-error/20 text-error border border-error/30 rounded-lg transition-colors disabled:opacity-50"
                  >
                    {t('jobs.deleteListed', { count: deleteAllMatching ? Math.min(deleteCount, MAX_DELETE_LISTED) : deletableListed.length })}
                  </button>
                )}
              </div>
            </div>
            {notice && <div role="status" className="mb-3 text-xs text-success">{notice}</div>}
            {runsPage.state === 'error' && <ErrorState className="mb-3" title={t('jobs.runsError', { message: errorText(runsPage.message) })} />}
            {runsTotal === null ? (
              runsPage.state !== 'error' && <SkeletonTable rows={6} columns={runColumns.length} />
            ) : runsTotal === 0 ? (
              <EmptyState className="bg-surface border border-border rounded-xl" message={t('jobs.noRuns')} />
            ) : (
              <>
                {runsQuery ? (
                  <DataTable
                    columns={runColumns}
                    data={serverRuns?.items ?? []}
                    keyExtractor={run => run.id}
                    onRowClick={run => navigate(`/${encodeURIComponent(run.jobId)}`)}
                  />
                ) : (
                  <DataTable
                    columns={runColumns}
                    data={listedRuns}
                    page={{ index: clampPage(runsPaging.page, listedRuns.length, runsPaging.pageSize), size: runsPaging.pageSize }}
                    keyExtractor={run => run.id}
                    onRowClick={run => navigate(`/${encodeURIComponent(run.jobId)}`)}
                  />
                )}
                <Pagination
                  page={runsPaging.page}
                  pageSize={runsPaging.pageSize}
                  total={runsTotal}
                  onPage={runsPaging.setPage}
                  onPageSize={runsPaging.setPageSize}
                  sizes={API_PAGE_SIZES}
                />
              </>
            )}
          </section>
        )}
      </div>

      <RunDetailsModal
        run={detailsRun}
        onClose={() => setDetailsRun(null)}
        statusBadge={status => <Badge variant={OUTCOME_VARIANT[outcomeOf(status)]} dot>{statusLabel(status)}</Badge>}
        triggerLabel={triggerLabel}
      />
      {asking && (
        <ParametersDialog
          title={t('definitions.params.startTitle', { name: asking.name })}
          params={asking.params ?? []}
          submitLabel={t('definitions.params.start')}
          cancelLabel={t('definitions.cancel')}
          onSubmit={async values => { const job = asking; setAsking(null); await runAction(job.id, 'trigger', values); }}
          onClose={() => setAsking(null)}
        />
      )}
      {dialog}
    </div>
  );
}
