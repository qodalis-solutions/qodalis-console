import { useEffect, useMemo, useState } from 'react';
import {
  Badge, ChoiceSelect, DataTable, EmptyState, ErrorState, ExtensionLink, Pagination, Select, SkeletonTable,
  useApi, useAsync, useClampPage, useLiveReload, useQueryParams, useQueryPaging,
} from '@qodalis/console-kit';
import { listRuns } from './api';
import { NONE } from './flowParts';
import { STATUS_VARIANT } from './flowsView';
import { useI18n } from './i18n';
import { durationOf, formatDuration } from './runView';
import { waitingLines } from './waitingText';
import { RUN_STATUSES, WAIT_KINDS, type FlowRun, type RunStatus, type WaitKind, type WaitingFor } from './types';
import { BUTTON, MobileMeta, Toolbar } from './ui';

const PREFIX = 'r';
const WAIT_OVER = ['10m', '1h', '1d', '7d'] as const;

/** Sets `?run=` (opens the run's detail), keeping the rest of the URL. */
export function useRunParam(): [string | null, (id: string | null) => void] {
  const [params, setParams] = useQueryParams();
  const set = (id: string | null) => setParams(prev => {
    const next = new URLSearchParams(prev);
    if (id) next.set('run', id);
    else next.delete('run');
    return next;
  });
  return [params.get('run'), set];
}

export const FAILED_OR_TIMED_OUT = 'failed,timed_out';

export function RunStatusBadge({ status }: { status: RunStatus }) {
  const { t } = useI18n();
  return <Badge variant={STATUS_VARIANT[status] ?? 'neutral'}>{t(`flows.run.status.${status}`)}</Badge>;
}

/** What a queued or waiting run waits for: the kind as a badge, the detail and how long it has been. */
export function WaitingText({ waiting, nodeName }: { waiting?: WaitingFor; nodeName?: (id: string) => string }) {
  const { t, formatDate } = useI18n();
  // "How long" moves on while the page is open
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  if (!waiting) return <span className="text-xs text-subtle">{NONE}</span>;
  const lines = waitingLines(waiting, t, iso => formatDate(iso), nodeName);
  const ms = waiting.since ? now - Date.parse(waiting.since) : null;
  return (
    <div className="min-w-0 space-y-0.5">
      <Badge variant={waiting.kind === 'worker' ? 'warning' : 'neutral'}>{t(`flows.waiting.kind.${waiting.kind}`)}</Badge>
      {lines.map((line, i) => <div key={i} className="text-xs text-muted truncate max-w-[22rem]" title={line}>{line}</div>)}
      {ms !== null && ms >= 0 && <div className="text-[11px] text-subtle" title={waiting.since ? formatDate(waiting.since) : undefined}>{t('flows.waiting.for', { duration: formatDuration(ms) })}</div>}
    </div>
  );
}

export function VersionText({ run }: { run: Pick<FlowRun, 'flowVersion'> }) {
  const { t } = useI18n();
  return <span className="text-xs text-muted">{run.flowVersion === 0 ? t('flows.runs.draft') : `v${run.flowVersion}`}</span>;
}

/**
 * The runs of one flow (`flowId`), or of every flow (`allFlows`, with a flow column and a flow name filter): status filter
 * and paging in the URL under their own prefix (`rstatus`, `rflow`, `rpage`, `rsize`); a row opens the run (`?run=`).
 */
export default function RunsTab({ flowId, allFlows = false }: { flowId?: string; allFlows?: boolean }) {
  const { t, formatDate, formatRelative } = useI18n();
  const api = useApi();
  const [params, setParams] = useQueryParams();
  const [, openRun] = useRunParam();
  const paging = useQueryPaging({ prefix: PREFIX });
  const status = (params.get(`${PREFIX}status`) as RunStatus | null) ?? '';
  const flowName = params.get(`${PREFIX}flow`) ?? '';
  const waiting = (params.get(`${PREFIX}waiting`) as WaitKind | null) ?? '';
  const waitingOver = params.get(`${PREFIX}waitover`) ?? '';
  // The Overview's links filter by time (ISO, on `createdAt`): `rfrom` and `rto` in the URL
  const from = params.get(`${PREFIX}from`) ?? '';
  const to = params.get(`${PREFIX}to`) ?? '';
  const set = (patch: Record<string, string>) => setParams(prev => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    next.delete(`${PREFIX}page`);
    return next;
  });
  const flow = flowId ?? (flowName || undefined);
  const list = useAsync(
    () => listRuns(api, { flow, status: status || undefined, from: from || undefined, to: to || undefined, waitingFor: waiting ? [waiting] : undefined, waitingOver: waitingOver || undefined, sort: waiting || waitingOver ? 'waiting' : undefined, page: paging.page + 1, size: paging.pageSize }),
    [api, flow, status, from, to, waiting, waitingOver, paging.page, paging.pageSize],
  );
  useClampPage(paging, list.data?.total);
  useLiveReload('flow:run-*', list.refresh, { delay: 1000 });
  const filtered = !!status || !!from || !!to || !!waiting || !!waitingOver || (allFlows && !!flowName);
  // "Failed or timed out" is what the overview's failed tile counts: the server takes several statuses, comma separated
  const options = useMemo(() => [...RUN_STATUSES.map(s => ({ value: s as string, label: t(`flows.run.status.${s}`) })), { value: FAILED_OR_TIMED_OUT, label: t('flows.run.status.failed_or_timed_out') }], [t]);

  return (
    <div className="space-y-3">
      <Toolbar>
        {allFlows && <ChoiceSelect provider="flows" size="sm" width="responsive" label={t('flows.runs.flowFilter')} placeholder={t('flows.runs.flowFilter')} value={flowName} onChange={v => set({ [`${PREFIX}flow`]: v })} fallbackToText allowCustom />}
        <Select<string>
          label={t('flows.runs.statusFilter')}
          placeholder={t('flows.runs.statusFilter')}
          value={status || null}
          onChange={v => set({ [`${PREFIX}status`]: v })}
          onClear={() => set({ [`${PREFIX}status`]: '' })}
          options={options}
        />
        <Select<string>
          label={t('flows.runs.waitingFilter')}
          placeholder={t('flows.runs.waitingFilter')}
          value={waiting || null}
          onChange={v => set({ [`${PREFIX}waiting`]: v })}
          onClear={() => set({ [`${PREFIX}waiting`]: '' })}
          options={WAIT_KINDS.map(k => ({ value: k as string, label: t(`flows.waiting.kind.${k}`) }))}
        />
        <Select<string>
          label={t('flows.runs.waitingOverFilter')}
          placeholder={t('flows.runs.waitingOverFilter')}
          value={waitingOver || null}
          onChange={v => set({ [`${PREFIX}waitover`]: v })}
          onClear={() => set({ [`${PREFIX}waitover`]: '' })}
          options={WAIT_OVER.map(v => ({ value: v, label: t(`flows.runs.waitingOver.${v}`) }))}
        />
        {filtered && <button type="button" className={BUTTON} onClick={() => set({ [`${PREFIX}status`]: '', [`${PREFIX}from`]: '', [`${PREFIX}to`]: '', [`${PREFIX}flow`]: '', [`${PREFIX}waiting`]: '', [`${PREFIX}waitover`]: '' })}>{t('flows.filter.clear')}</button>}
      </Toolbar>
      {(from || to) && <p className="text-xs text-muted" data-testid="runs-time-filter">{t('flows.runs.timeFilter', { from: from ? formatDate(from) : '…', to: to ? formatDate(to) : '…' })}</p>}
      {list.loading && !list.data ? (
        <SkeletonTable rows={5} columns={5} label={t('flows.loading')} />
      ) : !list.data ? (
        <ErrorState title={t('flows.runs.loadFailed')} error={list.error} onRetry={list.refetch} />
      ) : (
        <>
          <DataTable
            data={list.data.items}
            keyExtractor={r => r.id}
            onRowClick={r => openRun(r.id)}
            emptyMessage={<EmptyState message={filtered ? t('flows.runs.noMatch') : t('flows.runs.empty')} />}
            columns={[
              {
                key: 'status',
                header: t('flows.runs.col.status'),
                render: r => (
                  <div className="min-w-0">
                    <button type="button" onClick={e => { e.stopPropagation(); openRun(r.id); }} aria-label={t('flows.runs.open', { id: r.id })} className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded">
                      <RunStatusBadge status={r.status} />
                    </button>
                    {r.debug && <span className="ml-1"><Badge variant="info">{t('flows.runs.debug')}</Badge></span>}
                    <MobileMeta>
                      <VersionText run={r} />
                      <span>{r.startedAt ? formatRelative(r.startedAt) : NONE}</span>
                    </MobileMeta>
                  </div>
                ),
              },
              ...(allFlows ? [{ key: 'flow', header: t('flows.runs.col.flow'), render: (r: FlowRun) => <ExtensionLink to={`/${encodeURIComponent(r.flowId)}`} onClick={e => e.stopPropagation()} className="font-mono text-xs text-heading hover:underline">{r.flowName}</ExtensionLink> }] : []),
              { key: 'waiting', header: t('flows.runs.col.waiting'), className: 'hidden md:table-cell', render: (r: FlowRun) => <WaitingText waiting={r.waitingFor} /> },
              { key: 'version', header: t('flows.runs.col.version'), className: 'hidden sm:table-cell', render: (r: FlowRun) => <VersionText run={r} /> },
              { key: 'by', header: t('flows.runs.col.startedBy'), className: 'hidden md:table-cell', render: (r: FlowRun) => <span className="text-xs text-muted">{r.startedBy?.userName ?? NONE}</span> },
              {
                key: 'started',
                header: t('flows.runs.col.started'),
                className: 'hidden sm:table-cell',
                render: (r: FlowRun) => {
                  const at = r.startedAt ?? r.createdAt;
                  return <span className="text-xs text-muted whitespace-nowrap" title={formatDate(at)}>{formatRelative(at)}</span>;
                },
              },
              {
                key: 'duration',
                header: t('flows.runs.col.duration'),
                className: 'hidden md:table-cell',
                render: (r: FlowRun) => {
                  const ms = durationOf(r.startedAt, r.completedAt);
                  return <span className="text-xs text-muted whitespace-nowrap">{ms === null ? NONE : formatDuration(ms)}</span>;
                },
              },
              { key: 'error', header: t('flows.runs.col.error'), className: 'hidden lg:table-cell', render: (r: FlowRun) => (r.error ? <span className="font-mono text-xs text-error">{r.error.code}</span> : <span className="text-xs text-subtle">{NONE}</span>) },
            ]}
          />
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </>
      )}
    </div>
  );
}
