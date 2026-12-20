import { useEffect } from 'react';
import { Badge, DataTable, EmptyState, ErrorState, Pagination, SkeletonTable, shortDuration, useApi, useAsync, useClampPage, useQueryPaging } from '@qodalis/console-kit';
import { getRuns, runExportPath, type ReportFormatInfo, type RunSummary } from './api';
import ExportMenu from './ExportMenu';
import { POLL_MS } from './runWatch';
import { useI18n, type MessageKey } from './i18n';
import { BUTTON, MobileMeta } from './ui';

const TONE = { completed: 'success', partial: 'warning', failed: 'error', queued: 'neutral', running: 'info' } as const;
const PENDING = (status: string) => status === 'queued' || status === 'running';

/** The run history of a report (paged, the page in the URL as `runpage`/`runsize`): open a run, export one that kept its rows. */
export default function RunsTab({ reportId, formats, canExport, onOpen, refreshKey, timeoutSeconds }: {
  reportId: string;
  formats: ReportFormatInfo[];
  canExport: boolean;
  onOpen: (run: RunSummary) => void;
  refreshKey?: unknown;
  timeoutSeconds?: number;
}) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const paging = useQueryPaging({ prefix: 'run' });
  const list = useAsync(() => getRuns(api, reportId, paging.page + 1, paging.pageSize), [api, reportId, paging.page, paging.pageSize, refreshKey]);
  useClampPage(paging, list.data?.total);
  // Work handed to a worker ends on its own: refresh while any run on this page is queued or running (not while the page is hidden)
  const anyPending = !!list.data?.items.some(r => PENDING(r.status));
  const { refresh } = list;
  useEffect(() => {
    if (!anyPending) return;
    const id = setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
    return () => clearInterval(id);
  }, [anyPending, refresh]);

  if (list.loading && !list.data) return <SkeletonTable rows={4} columns={5} label={t('reports.loading')} />;
  if (!list.data) return <ErrorState title={t('reports.runs.loadFailed')} error={list.error} onRetry={list.refetch} />;

  return (
    <div className="space-y-3">
      <DataTable
        data={list.data.items}
        keyExtractor={r => r.id}
        emptyMessage={<EmptyState message={t('reports.runs.empty')} />}
        columns={[
          {
            key: 'startedAt',
            header: t('reports.runs.startedAt'),
            render: r => (
              <div>
                <span className="whitespace-nowrap">{formatDate(r.startedAt, { dateStyle: 'medium', timeStyle: 'short' })}</span>
                <MobileMeta><Badge variant={TONE[r.status]}>{t(`reports.runs.status.${r.status}` as MessageKey)}</Badge>{!PENDING(r.status) && <span>{shortDuration(r.duration)}</span>}</MobileMeta>
              </div>
            ),
          },
          { key: 'status', header: t('reports.runs.status'), className: 'hidden sm:table-cell', render: r => <Badge variant={TONE[r.status]}>{t(`reports.runs.status.${r.status}` as MessageKey)}</Badge> },
          { key: 'trigger', header: t('reports.runs.trigger'), className: 'hidden md:table-cell', render: r => <span className="text-xs text-muted">{t(`reports.runs.trigger.${r.trigger}` as MessageKey)}</span> },
          { key: 'user', header: t('reports.runs.user'), className: 'hidden md:table-cell', render: r => <span className="text-xs text-muted">{r.user ?? '—'}</span> },
          { key: 'duration', header: t('reports.runs.duration'), className: 'hidden sm:table-cell', render: r => <span className="text-xs text-muted tabular-nums">{PENDING(r.status) ? '—' : shortDuration(r.duration)}</span> },
          { key: 'rows', header: t('reports.runs.rows'), className: 'hidden lg:table-cell', render: r => <span className="text-xs text-muted">{r.rowsKept === false ? t('reports.runs.rowsNotKept') : t('reports.runs.rowsKept')}</span> },
          {
            key: 'actions',
            header: '',
            className: 'w-px whitespace-nowrap',
            render: r => (
              <div className="flex items-center gap-2">
                <button type="button" className={BUTTON} disabled={PENDING(r.status)} onClick={() => onOpen(r)} aria-label={`${t('reports.runs.open')} ${formatDate(r.startedAt, { dateStyle: 'medium', timeStyle: 'short' })}`}>{t('reports.runs.open')}</button>
                {canExport && r.rowsKept !== false && !PENDING(r.status) && (
                  <ExportMenu formats={formats} path={format => runExportPath(reportId, r.id, format)} fallbackName={format => `${reportId}-${r.id}.${format}`} label={t('reports.export.menu')} timeoutSeconds={timeoutSeconds} />
                )}
              </div>
            ),
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
    </div>
  );
}
