import { useState } from 'react';
import { DataTable, EmptyState, ErrorState, Pagination, SkeletonTable, useAsync, useClampPage, useConfirm, useConsole, useQueryPaging, API_PAGE_SIZES } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { errorMessage, listVersions, restoreVersion } from './api';

const BUTTON = 'px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed';

/**
 * The versions of a runtime job, newest first (every save is one), paged in the URL (`verpage`, `versize`). Restore
 * replaces the job's definition with that version after a confirmation (a restore is itself a new version).
 */
export default function VersionsTab({ jobId, canRestore, onRestored }: { jobId: string; canRestore: boolean; onRestored: () => void }) {
  const { t, formatDate } = useI18n();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const paging = useQueryPaging({ prefix: 'ver' });
  const [busy, setBusy] = useState<number | null>(null);
  const list = useAsync(() => listVersions(jobId, { page: paging.page + 1, size: paging.pageSize }), [jobId, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);

  const restore = async (version: number) => {
    const ok = await confirm({
      title: t('definitions.versions.restoreTitle', { version }),
      message: t('definitions.versions.restoreMessage', { version }),
      confirmLabel: t('definitions.versions.restoreConfirm'),
      cancelLabel: t('definitions.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(version);
    try {
      await restoreVersion(jobId, version);
      notify(t('definitions.versions.restored', { version }), 'success');
      list.refresh();
      onRestored();
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  if (list.loading && !list.data) return <SkeletonTable rows={3} columns={4} label={t('definitions.loading')} />;
  if (!list.data) return <ErrorState title={t('definitions.versions.loadFailed')} error={list.error} onRetry={list.refetch} />;
  return (
    <div className="space-y-3">
      <DataTable
        data={list.data.items}
        keyExtractor={v => String(v.version)}
        emptyMessage={<EmptyState message={t('definitions.versions.empty')} />}
        columns={[
          { key: 'version', header: t('definitions.versions.version'), render: v => <span className="font-mono text-sm text-heading">{t('definitions.versions.name', { version: v.version })}</span> },
          { key: 'at', header: t('definitions.versions.savedAt'), render: v => <span className="text-xs text-muted whitespace-nowrap">{v.savedAt ? formatDate(v.savedAt) : '—'}</span> },
          { key: 'by', header: t('definitions.versions.savedBy'), className: 'hidden sm:table-cell', render: v => <span className="text-xs text-muted">{v.savedBy ?? '—'}</span> },
          {
            key: 'actions',
            header: '',
            className: 'w-px whitespace-nowrap',
            render: v => canRestore && (
              <button type="button" className={BUTTON} disabled={busy !== null} aria-label={t('definitions.versions.restoreLabel', { version: v.version })} onClick={() => void restore(v.version)}>
                {t('definitions.versions.restore')}
              </button>
            ),
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={API_PAGE_SIZES} />
      {dialog}
    </div>
  );
}
