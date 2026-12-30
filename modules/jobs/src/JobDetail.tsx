import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from './router';
import { getJob, getJobHistory, getJobExecution, getJobRunLogs, triggerJob, pauseJob, resumeJob, stopJob, cancelJob, deleteJobRun, deleteJobRuns, offers, formatSpan } from './api';
import JobEditModal from './JobEditModal';
import RuntimeJobActions from './definitions/RuntimeJobActions';
import OriginKindBadges from './definitions/OriginKindBadges';
import VersionsTab from './definitions/VersionsTab';
import { isDefinitionId, originOf } from './definitions/api';
import RunDetailsModal from './RunDetailsModal';
import { runLogLine, type RunSummary } from './runDetails';
import type { JobExecutionDto } from './types';
import { formatProperties } from './api';
import { useI18n } from './i18n';
import { JOB_OVERLAP_POLICIES, JOB_STATUSES, JOB_TRIGGER_TYPES } from './messages';
import { OUTCOMES, OUTCOME_COLORS, isJobBusy, outcomeOf, runStats, runningSummary, shortDuration } from './jobInsights';
import JobTags from './JobTags';
import JobActionGroup from './JobActionGroup';
import type { JobAction } from './jobActions';
import { retentionLimits, retentionSource } from './retention';
import { API_PAGE_SIZES, DEFAULT_PAGE_SIZE, Pagination, useClampPage, useQueryPaging, ErrorState, SkeletonChartCard, SkeletonPage, SkeletonStatCards, SkeletonTable, ColumnChart, type Column, ChartCard, ChartLegend, useConfirm, ParametersDialog, DeleteIcon, DetailsIcon, LogsIcon, RunAgainIcon, JOB_STATE_RELOAD_DELAY, useLiveReload, useAsync, useConsole, usePageContext, PageHeader, Badge, DataTable, MonoPanel, StatCard, Select, ButtonGroup } from '@qodalis/console-kit';

/** Runs in the duration chart and its stats. */
const CHART_RUNS = 50;
/** Statuses every server filters its history by. */
const HISTORY_STATUSES = ['completed', 'failed', 'cancelled', 'running'] as const;

const isOneOf = <T extends string>(list: readonly T[], value: string): value is T => (list as readonly string[]).includes(value);

function jobStatusVariant(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  switch (status) {
    case 'active':
    case 'running':
    case 'completed':
    case 'succeeded':
      return 'success';
    case 'paused':
      return 'warning';
    case 'stopped':
    case 'failed':
    case 'error':
      return 'error';
    case 'scheduled':
      return 'info';
    default:
      return 'neutral';
  }
}

export default function JobDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t, formatDate: formatDateTime, formatNumber, formatRelative } = useI18n();
  const { confirm, dialog } = useConfirm();
  const { hasPermission } = useConsole();
  // The runs' page and size live in the URL (`runpage`, `runsize`)
  const paging = useQueryPaging({ prefix: 'run' });
  const { page, pageSize, setPage } = paging;
  const [historyStatus, setHistoryStatus] = useState('');
  // The run whose log lines the panel shows, and the page of them (the panel is not a page of its own: kept here)
  const [viewedRun, setViewedRun] = useState<string | null>(null);
  const [logPaging, setLogPaging] = useState<{ page: number; size: number }>({ page: 0, size: DEFAULT_PAGE_SIZE });
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  /** The run control waiting for the server (its segment spins). */
  const [pendingAction, setPendingAction] = useState<JobAction | null>(null);

  const { data: job, loading: jobLoading, error: jobError, refetch: refetchJob, refresh: refreshJob } = useAsync(
    () => getJob(id!),
    [id]
  );

  usePageContext(job ? {
    plugin: 'jobs',
    kind: 'job',
    id: job.id,
    title: job.name,
    data: { status: job.status, group: job.group, ...(job.kind ? { kind: job.kind } : {}) },
  } : undefined);

  const { data: history, loading: historyLoading, error: historyError, refetch: refetchHistory, refresh: refreshHistory } = useAsync(
    () => getJobHistory(id!, { limit: pageSize, offset: page * pageSize, status: historyStatus || undefined }),
    [id, page, pageSize, historyStatus]
  );

  useClampPage(paging, history?.total);

  const { data: logs, loading: logsLoading, error: logsError } = useAsync(
    () => (viewedRun && id ? getJobRunLogs(id, viewedRun, { page: logPaging.page + 1, size: logPaging.size }) : Promise.resolve(null)),
    [id, viewedRun, logPaging.page, logPaging.size],
  );
  useClampPage({ page: logPaging.page, pageSize: logPaging.size, setPage: next => setLogPaging(p => ({ ...p, page: next })) }, logs?.total);

  const { data: recent, loading: recentLoading, refetch: refetchRecent, refresh: refreshRecent } = useAsync(
    () => getJobHistory(id!, { limit: CHART_RUNS }),
    [id]
  );


  // Oldest on the left
  const chartRuns = recent ? [...recent.items].reverse() : [];
  const stats = runStats(chartRuns);
  const lastFailure = recent?.items.find(run => outcomeOf(run.status) === 'failed');
  const percent = (value: number | null) => (value === null ? '—' : formatNumber(value, { style: 'percent', maximumFractionDigits: 1 }));

  const formatDate = (iso: string | null) => (iso ? formatDateTime(iso) : '—');
  const formatDuration = (ms: number | null | undefined) => {
    if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—';
    if (ms < 1000) return formatNumber(ms, { style: 'unit', unit: 'millisecond', unitDisplay: 'narrow' });
    return formatNumber(ms / 1000, { style: 'unit', unit: 'second', unitDisplay: 'narrow', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };
  const statusLabel = (status: string) => (isOneOf(JOB_STATUSES, status) ? t(`jobs.status_${status}`) : status);
  const triggerLabel = (type: string) => (isOneOf(JOB_TRIGGER_TYPES, type) ? t(`jobs.trigger_${type}`) : type);
  const overlapLabel = (policy: string) => (isOneOf(JOB_OVERLAP_POLICIES, policy) ? t(`jobs.overlap_${policy}`) : policy);

  const [editing, setEditing] = useState(false);
  // Any event of this job (a run, a state change, new options, deleted runs): reload what shows it, quietly.
  // Not while its settings are being edited: the form compares against the job it opened with.
  useLiveReload('job:*', () => { refreshJob(); refreshHistory(); refreshRecent(); }, {
    filter: event => event.jobId === id,
    paused: editing,
    delay: JOB_STATE_RELOAD_DELAY,
  });
  const [selectedRun, setSelectedRun] = useState<string | null>(null);
  const [detailsRun, setDetailsRun] = useState<RunSummary | null>(null);
  const showDetails = (exec: JobExecutionDto) => setDetailsRun({ ...exec, jobId: exec.jobId || id! });
  // A link to a run (`?run=<execId>`, e.g. from a bar of the jobs list) opens its details
  const [params, setParams] = useSearchParams();
  const linkedRun = params.get('run');
  useEffect(() => {
    if (!id || !linkedRun) return;
    let stale = false;
    getJobExecution(id, linkedRun)
      .then(exec => { if (!stale) setDetailsRun({ ...exec, jobId: exec.jobId || id }); })
      .catch(err => { if (!stale) setActionError(t('jobs.runLoadFailedLink', { message: err instanceof Error ? err.message : String(err) })); });
    return () => { stale = true; };
    // Loaded once per linked run; `t` changes with the language only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, linkedRun]);
  const closeDetails = () => {
    setDetailsRun(null);
    if (linkedRun) setParams(prev => { const next = new URLSearchParams(prev); next.delete('run'); return next; }, { replace: true });
  };
  const canDeleteRuns = offers(job, 'delete-runs');
  const running = !!job && isJobBusy(job);

  function handleAction(action: JobAction) {
    if (action !== 'cancel') {
      void runAction(action);
      return;
    }
    void confirm({
      title: t('jobs.cancelRun'),
      message: t('jobs.cancelRunConfirm'),
      confirmLabel: t('jobs.cancelRun'),
      cancelLabel: t('jobs.keepRunning'),
      tone: 'danger',
      onConfirm: () => runAction(action),
    });
  }

  /** A job with parameters asks for them first (the dialog calls `runAction` again with the values). */
  const [asking, setAsking] = useState(false);

  async function runAction(action: JobAction, params?: Record<string, unknown>) {
    if (!id) return;
    if (action === 'trigger' && !params && job?.params && job.params.length > 0) {
      setAsking(true);
      return;
    }
    setActionError(null);
    setPendingAction(action);
    try {
      if (action === 'cancel') await cancelJob(id);
      else if (action === 'trigger') await triggerJob(id, params);
      else if (action === 'pause') await pauseJob(id);
      else if (action === 'resume') await resumeJob(id);
      else if (action === 'stop') await stopJob(id);
      refetchJob();
      refetchHistory();
      refetchRecent();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('jobs.actionFailed'));
    } finally {
      setPendingAction(null);
    }
  }

  /** The page shows one run fewer (or none of a status): step back when the page would be empty. */
  function afterDelete(removed: number) {
    if (history && page > 0 && history.items.length <= removed) setPage(page - 1);
    else refetchHistory();
    refetchRecent();
    refetchJob();
  }

  function handleDeleteRun(execution: JobExecutionDto) {
    void confirm({
      title: t('jobs.deleteRunTitle'),
      message: t('jobs.deleteRunConfirm'),
      confirmLabel: t('jobs.deleteRun'),
      tone: 'danger',
      onConfirm: () => deleteRun(execution),
    });
  }

  async function deleteRun(execution: JobExecutionDto) {
    if (!id) return;
    setActionError(null);
    setNotice(null);
    try {
      await deleteJobRun(id, execution.id);
      if (selectedRun === execution.id) setSelectedRun(null);
      setViewedRun(null);
      afterDelete(1);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('jobs.actionFailed'));
    }
  }

  /** Deletes the runs the status filter shows, or every finished run. */
  function handleDeleteRuns() {
    const status = historyStatus || undefined;
    void confirm({
      title: t('jobs.deleteRunsTitle'),
      message: status ? t('jobs.deleteRunsStatusConfirm', { status: statusLabel(status) }) : t('jobs.deleteRunsAllConfirm'),
      confirmLabel: t('common.delete'),
      tone: 'danger',
      onConfirm: () => deleteRuns(status),
    });
  }

  async function deleteRuns(status: string | undefined) {
    if (!id) return;
    setActionError(null);
    setNotice(null);
    setDeleting(true);
    try {
      const { deleted } = await deleteJobRuns(id, status);
      setNotice(t('jobs.deletedRuns', { count: deleted }));
      setSelectedRun(null);
      setViewedRun(null);
      setPage(0);
      refetchHistory();
      refetchRecent();
      refetchJob();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('jobs.actionFailed'));
    } finally {
      setDeleting(false);
    }
  }

  function handleViewLogs(execution: JobExecutionDto) {
    setLogPaging(p => ({ ...p, page: 0 }));
    setViewedRun(execution.id);
  }

  const logLines = !viewedRun
    ? [t('jobs.logsHint')]
    : logsLoading
      ? [t('common.loading')]
      : logsError
        ? [t('jobs.logsError', { message: logsError })]
        : logs && logs.items.length > 0 ? logs.items.map(runLogLine) : [t('jobs.noLogs')];

  const durationColumns: Column[] = chartRuns.map(run => {
    const outcome = outcomeOf(run.status);
    return {
      key: run.id,
      segments: [{ key: outcome, value: typeof run.duration === 'number' ? run.duration : 0, color: OUTCOME_COLORS[outcome] }],
      title: formatDateTime(run.startedAt),
      rows: [{ label: statusLabel(run.status), value: shortDuration(run.duration), color: OUTCOME_COLORS[outcome] }],
      ariaLabel: `${formatDateTime(run.startedAt)}: ${statusLabel(run.status)}, ${shortDuration(run.duration)}`,
    };
  });
  const logPanel = useRef<HTMLDivElement>(null);

  const execColumns = [
    {
      key: 'id',
      header: t('jobs.id'),
      render: (exec: JobExecutionDto) => (
        <span className="font-mono text-xs text-muted">{exec.id.slice(0, 8)}...</span>
      ),
    },
    {
      key: 'status',
      header: t('jobs.status'),
      sortValue: (exec: JobExecutionDto) => exec.status,
      render: (exec: JobExecutionDto) => (
        <Badge variant={jobStatusVariant(exec.status)} dot>{statusLabel(exec.status)}</Badge>
      ),
    },
    {
      key: 'startedAt',
      header: t('jobs.started'),
      sortValue: (exec: JobExecutionDto) => Date.parse(exec.startedAt),
      render: (exec: JobExecutionDto) => (
        <span className="text-xs text-muted">{formatDate(exec.startedAt)}</span>
      ),
    },
    {
      key: 'duration',
      header: t('jobs.duration'),
      sortValue: (exec: JobExecutionDto) => exec.duration,
      render: (exec: JobExecutionDto) => (
        <span className="text-xs font-mono text-muted">{formatDuration(exec.duration)}</span>
      ),
    },
    {
      key: 'triggerType',
      header: t('jobs.trigger'),
      render: (exec: JobExecutionDto) => (
        <span className="text-xs text-subtle">{exec.triggerType ? triggerLabel(exec.triggerType) : '—'}</span>
      ),
    },
    {
      key: 'properties',
      header: t('jobs.properties'),
      render: (exec: JobExecutionDto) => {
        const values = formatProperties(exec.properties);
        return values.length > 0 ? (
          <div className="flex flex-wrap gap-1 max-w-[260px]">
            {values.map(v => (
              <span key={v} className="font-mono text-[11px] bg-control px-1.5 py-0.5 rounded truncate max-w-[180px]" title={v}>{v}</span>
            ))}
          </div>
        ) : <span className="text-subtle">—</span>;
      },
    },
    {
      key: 'error',
      header: t('jobs.errorColumn'),
      render: (exec: JobExecutionDto) => exec.error ? (
        <button
          onClick={e => { e.stopPropagation(); showDetails(exec); }}
          title={t('jobs.runShowError')}
          className="text-xs text-error truncate max-w-[200px] block text-left hover:underline"
        >
          {exec.error}
        </button>
      ) : <span className="text-subtle">—</span>,
    },
    {
      key: 'actions',
      header: '',
      render: (exec: JobExecutionDto) => (
        <div className="flex justify-end" onClick={e => e.stopPropagation()}>
          <ButtonGroup
            label={t('components.rowActions', { name: formatDateTime(exec.startedAt) })}
            labels="xl"
            items={[
              { key: 'logs', label: t('jobs.logs'), icon: <LogsIcon />, tone: 'primary', onClick: () => handleViewLogs(exec) },
              { key: 'details', label: t('jobs.runDetails'), icon: <DetailsIcon />, onClick: () => showDetails(exec) },
              ...(exec.status === 'failed' && offers(job, 'trigger') && !running ? [{
                key: 'again', label: t('jobs.runAgain'), icon: <RunAgainIcon />, tone: 'primary' as const,
                loading: pendingAction === 'trigger', disabled: pendingAction !== null, onClick: () => handleAction('trigger'),
              }] : []),
            ]}
            // Deleting is rarer and destructive: in the menu, behind a confirmation
            overflow={canDeleteRuns && exec.status !== 'running'
              ? [{ key: 'delete', label: t('jobs.deleteRun'), icon: <DeleteIcon />, tone: 'danger', onSelect: () => handleDeleteRun(exec) }]
              : []}
          />
        </div>
      ),
    },
  ];

  if (jobLoading && !job) {
    return (
      <div className="p-4 sm:p-6">
        <SkeletonPage label={t('jobs.loadingDetails')} columns={5} rows={5} />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={job?.name ?? t('jobs.detailTitle')}
        subtitle={job?.description ?? t('jobs.jobId', { id: id ?? '' })}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => navigate('/')}
              className="min-h-11 sm:min-h-8 px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors"
            >
              {t('jobs.back')}
            </button>
            {job && originOf(job) === 'file' && isDefinitionId(job.id) && (
              <button type="button" onClick={() => navigate(`/${encodeURIComponent(job.id)}/edit`)} className="px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors">{t('definitions.viewDefinition')}</button>
            )}
            {job && (hasPermission('jobs:manage') || hasPermission('jobs:edit')) && originOf(job) === 'ui' && (
              <RuntimeJobActions job={job} onChanged={refetchJob} onDeleted={() => navigate('/')} />
            )}
            {job && offers(job, 'update') && originOf(job) === 'code' && (
              <button
                onClick={() => setEditing(true)}
                className="min-h-11 sm:min-h-8 px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors"
              >
                {t('jobs.edit')}
              </button>
            )}
            {job && (
              <JobActionGroup job={job} onAction={action => handleAction(action)} pending={pendingAction} labels="sm" />
            )}
          </div>
        }
      />

      <RunDetailsModal
        run={detailsRun}
        onClose={closeDetails}
        statusBadge={status => <Badge variant={jobStatusVariant(status)} dot>{statusLabel(status)}</Badge>}
        triggerLabel={triggerLabel}
      />
      {editing && job && (
        <JobEditModal job={job} onClose={() => setEditing(false)} onSaved={() => { refetchJob(); }} />
      )}

      <div className="p-4 sm:p-6 space-y-6">
        {jobError && !job && <ErrorState error={jobError} onRetry={refetchJob} />}
        {actionError && (
          <div className="text-error text-sm p-3 bg-error/10 border border-error/20 rounded-lg">
            {actionError}
          </div>
        )}

        {/* Job Info */}
        {job && (
          <div className="bg-surface border border-border rounded-xl p-5">
            <h3 className="text-sm font-semibold text-heading">{t('jobs.jobInfo')}</h3>
            <div className="mb-3"><OriginKindBadges job={job} /></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-subtle">{t('jobs.status')}</span>
                <Badge variant={jobStatusVariant(job.status)} dot>{statusLabel(job.status)}</Badge>
              </div>
              <div className="flex justify-between">
                <span className="text-subtle">{t('jobs.group')}</span>
                <span className="text-text text-xs font-mono">{job.group || '—'}</span>
              </div>
              {job.tags !== undefined && job.tags !== null && (
                <div className="flex justify-between gap-4">
                  <span className="text-subtle">{t('jobs.tags')}</span>
                  {job.tags.length > 0
                    ? <JobTags tags={job.tags} className="justify-end" />
                    : <span className="text-text text-xs font-mono">—</span>}
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-subtle">{t('jobs.schedule')}</span>
                <span className="text-text text-xs font-mono">{job.schedule ?? '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-subtle">{t('jobs.interval')}</span>
                <span className="text-text text-xs font-mono">{formatSpan(job.interval) ? t('jobs.every', { interval: formatSpan(job.interval)! }) : '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-subtle">{t('jobs.lastRun')}</span>
                <span className="text-text text-xs">{formatDate(job.lastRunAt)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-subtle">{t('jobs.nextRun')}</span>
                <span className="text-text text-xs">{formatDate(job.nextRunAt)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-subtle">{t('jobs.lastDuration')}</span>
                <span className="text-text text-xs font-mono">{formatDuration(job.lastRunDuration)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-subtle">{t('jobs.maxRetries')}</span>
                <span className="text-text text-xs font-mono">{job.maxRetries}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-subtle">{t('jobs.overlapPolicy')}</span>
                <span className="text-text text-xs font-mono">{job.overlapPolicy ? overlapLabel(job.overlapPolicy) : '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-subtle">{t('jobs.maxConcurrentRuns')}</span>
                <span className="text-text text-xs font-mono">{job.maxConcurrentRuns ?? 1}</span>
              </div>
              {runningSummary(job) && (
                <div className="flex justify-between">
                  <span className="text-subtle">{t('jobs.runningNow')}</span>
                  <span className="text-text text-xs font-mono">{t(runningSummary(job)!.key, runningSummary(job)!.params)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-subtle">{t('jobs.timeout')}</span>
                <span className="text-text text-xs font-mono">{formatSpan(job.timeout) ?? '—'}</span>
              </div>
            </div>
          </div>
        )}

        {/* History retention: absent on servers before 1.0.0-beta.28 */}
        {job && job.historyRetention !== undefined && (() => {
          const retention = job.historyRetention;
          const source = retentionSource(retention);
          return (
            <div className="bg-surface border border-border rounded-xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-semibold text-heading">{t('jobs.retention')}</h3>
                <Badge variant={source === 'overridden' || source === 'keepAll' ? 'info' : 'neutral'}>{t(`jobs.retention_${source}`)}</Badge>
              </div>
              {retention && !retention.keepAll ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm">
                  {retentionLimits(retention).map(({ limit, value }) => (
                    <div key={limit} className="flex justify-between">
                      <span className="text-subtle">{t(`jobs.retention_${limit}`)}</span>
                      <span className="text-text text-xs font-mono">{value ?? t('jobs.retentionNoLimit')}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted">{t(retention ? 'jobs.retentionKeepAllNote' : 'jobs.retentionForeverNote')}</p>
              )}
            </div>
          );
        })()}

        {/* Recent runs: stats and durations */}
        {recentLoading && !recent && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4"><SkeletonStatCards count={4} inRow /></div>
            <SkeletonChartCard height={150} label={t('jobs.durationChart')} />
          </>
        )}
        {recent && recent.items.length > 0 && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard label={t('jobs.successRate')} value={percent(stats.successRate)} sub={t('jobs.successRateSub')} />
              <StatCard
                label={t('jobs.failedRuns')}
                value={formatNumber(stats.failed)}
                sub={lastFailure ? t('jobs.lastFailure', { time: formatRelative(lastFailure.startedAt) }) : t('jobs.noFailures')}
                subColor={stats.failed > 0 ? 'text-error' : undefined}
              />
              <StatCard
                label={t('jobs.avgDuration')}
                value={shortDuration(stats.avgDuration)}
                sub={stats.p95Duration !== null ? t('jobs.durationSub', { p95: shortDuration(stats.p95Duration), max: shortDuration(stats.maxDuration) }) : undefined}
              />
              <StatCard
                label={t('jobs.runs')}
                value={formatNumber(stats.total)}
                sub={t('jobs.runsSub', { succeeded: formatNumber(stats.succeeded), failed: formatNumber(stats.failed) })}
              />
            </div>
            <ChartCard
              title={t('jobs.durationChart')}
              note={t('jobs.durationNote')}
              legend={<ChartLegend items={OUTCOMES.filter(o => stats[o] > 0).map(o => ({ label: t(`jobs.outcome_${o}`), color: OUTCOME_COLORS[o], value: formatNumber(stats[o]) }))} />}
            >
              <ColumnChart
                columns={durationColumns}
                xTicks={[]}
                formatValue={v => shortDuration(v)}
                selectedKey={selectedRun}
                onSelect={key => {
                  setSelectedRun(key);
                  const run = key && chartRuns.find(r => r.id === key);
                  if (!run) return;
                  handleViewLogs(run);
                  logPanel.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }}
                stale={recentLoading}
                height={150}
                ariaLabel={t('jobs.durationChart')}
              />
            </ChartCard>
          </>
        )}

        {job && originOf(job) === 'ui' && (
          <section aria-label={t('definitions.versions.title')} className="space-y-3">
            <h3 className="text-sm font-semibold text-heading">{t('definitions.versions.title')}</h3>
            <VersionsTab jobId={job.id} canRestore={hasPermission('jobs:edit')} onRestored={refetchJob} />
          </section>
        )}

        {/* Executions */}
        <div>
        <div className="flex flex-wrap items-center justify-between mb-3 gap-3">
            <h3 className="text-sm font-semibold text-heading">{t('jobs.history')}</h3>
            <div className="flex items-center gap-3">
              {history && (
                <span className="text-xs text-subtle">{t('jobs.totalExecutions', { count: history.total ?? history.items?.length ?? 0 })}</span>
              )}
              <Select
                label={t('jobs.allResults')}
                options={[{ value: '', label: t('jobs.allResults') }, ...HISTORY_STATUSES.map(s => ({ value: s, label: statusLabel(s) }))]}
                value={historyStatus}
                onChange={s => { setHistoryStatus(s); setPage(0); }}
                onClear={historyStatus ? () => { setHistoryStatus(''); setPage(0); } : undefined}
              />
              {canDeleteRuns && historyStatus !== 'running' && !!history?.total && (
                <button
                  onClick={handleDeleteRuns}
                  disabled={deleting}
                  className="px-3 py-1.5 text-xs bg-error/10 hover:bg-error/20 text-error border border-error/30 rounded-lg transition-colors disabled:opacity-50"
                >
                  {historyStatus ? t('jobs.deleteRunsStatus', { status: statusLabel(historyStatus) }) : t('jobs.deleteRunsAll')}
                </button>
              )}
            </div>
          </div>
          {notice && <div role="status" className="mb-3 text-xs text-success">{notice}</div>}
          {historyError && <ErrorState className="mb-3" error={historyError} onRetry={refetchHistory} />}
          {historyLoading && !history && <SkeletonTable rows={5} columns={execColumns.length} label={t('jobs.loadingHistory')} />}
          {history && (
            <div className={historyLoading ? 'opacity-60 transition-opacity' : 'transition-opacity'} aria-busy={historyLoading}>
              <DataTable
                columns={execColumns}
                data={history.items}
                keyExtractor={exec => exec.id}
                onRowClick={handleViewLogs}
              />
              <Pagination page={page} pageSize={pageSize} total={history.total} onPage={setPage} onPageSize={paging.setPageSize} sizes={API_PAGE_SIZES} />
            </div>
          )}
        </div>

        {/* Log Viewer */}
        <div ref={logPanel}>
        <MonoPanel
          title={t('jobs.executionLogs')}
          lines={logLines}
          maxLines={500}
        />
        {viewedRun && logs && (
          <Pagination
            page={logPaging.page}
            pageSize={logPaging.size}
            total={logs.total}
            onPage={next => setLogPaging(p => ({ ...p, page: next }))}
            onPageSize={size => setLogPaging({ page: 0, size })}
            sizes={API_PAGE_SIZES}
          />
        )}
        </div>
      </div>
      {asking && job && (
        <ParametersDialog
          title={t('definitions.params.startTitle', { name: job.name })}
          params={job.params ?? []}
          submitLabel={t('definitions.params.start')}
          cancelLabel={t('definitions.cancel')}
          onSubmit={async values => { setAsking(false); await runAction('trigger', values); }}
          onClose={() => setAsking(false)}
        />
      )}
      {dialog}
    </div>
  );
}
