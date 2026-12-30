import { useState } from 'react';
import { Badge, DataTable, EmptyState, ErrorState, Modal, Pagination, SkeletonTable, downloadBlob, useApi, useAsync, useClampPage, useConfirm, useConsole, useQueryPaging } from '@qodalis/console-kit';
import { activateVersion, deleteVersion, exportVersion, getVersions, type SiteVersion } from './api';
import BuildWarnings from './BuildWarnings';
import { useI18n } from './i18n';
import { useErrorText } from './errors';
import type { TabProps } from './SitePanel';
import { ACTIONS_COL, BUTTON, MobileMeta, RowActions, Trunc } from './ui';

const NONE = '—';

/** The published versions of the site: the active one marked; activate (`site:publish`), export and delete (`site:admin`). */
export default function VersionsTab({ site, can, go, reloadSite }: TabProps) {
  const { t, formatDate } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify, fetch } = useConsole();
  const { confirm, dialog } = useConfirm();
  const paging = useQueryPaging();
  const list = useAsync(() => getVersions(api, site.id, { page: paging.page + 1, size: paging.pageSize }), [api, site.id, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const [busy, setBusy] = useState<string | null>(null);
  const [warned, setWarned] = useState<SiteVersion | null>(null);

  const activate = (v: SiteVersion) =>
    void confirm({
      title: t('site.versions.activateTitle', { number: v.number }),
      message: t('site.versions.activateMessage', { number: v.number }),
      confirmLabel: t('site.versions.activate'),
      onConfirm: async () => {
        try {
          await activateVersion(api, v.id);
          notify(t('site.versions.activated', { number: v.number }), 'success');
          list.refresh();
          reloadSite();
        } catch (err) {
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });

  const exportZip = async (v: SiteVersion) => {
    setBusy(`export:${v.id}`);
    try {
      downloadBlob(await exportVersion(fetch, v.id), `${site.name}-v${v.number}.zip`);
    } catch (err) {
      notify(`${t('site.versions.exportFailed', { number: v.number })}: ${errorText(err)}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  const remove = (v: SiteVersion) =>
    void confirm({
      title: t('site.versions.deleteTitle', { number: v.number }),
      message: t('site.versions.deleteMessage'),
      confirmLabel: t('site.versions.delete'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteVersion(api, v.id);
          notify(t('site.versions.deleted', { number: v.number }), 'success');
          list.refresh();
        } catch (err) {
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });

  if (list.loading && !list.data) return <SkeletonTable rows={3} columns={5} label={t('site.versions.loading')} />;
  if (!list.data) return <ErrorState title={t('site.versions.loadFailed')} error={list.error} onRetry={list.refetch} />;

  return (
    <div className="space-y-3">
      <DataTable
        data={list.data.items}
        keyExtractor={v => v.id}
        emptyMessage={<EmptyState message={t('site.versions.empty')} action={<button type="button" className={BUTTON} onClick={() => go({ tab: undefined })}>{t('site.versions.toPages')}</button>} />}
        columns={[
          {
            key: 'number',
            header: t('site.versions.number'),
            render: v => (
              <div className="min-w-0">
                <div className="font-medium text-heading whitespace-nowrap">
                  {t('site.versions.version', { number: v.number })}
                  {v.active && <span className="ml-2 align-middle"><Badge variant="success">{t('site.versions.active')}</Badge></span>}
                  {!!v.warnings?.length && (
                    <button
                      type="button"
                      className="ml-2 align-middle rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      aria-label={`${t('site.versions.warningsShow')}: ${t('site.versions.warningsBadge', { count: v.warnings.length })}`}
                      onClick={() => setWarned(v)}
                    >
                      <Badge variant="warning">{t('site.versions.warningsBadge', { count: v.warnings.length })}</Badge>
                    </button>
                  )}
                </div>
                {v.note && <Trunc text={v.note} className="text-xs text-muted" max="max-w-[16rem] xl:max-w-[26rem]" />}
                <details className="text-xs text-muted">
                  <summary className="cursor-pointer w-fit rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{t('site.versions.routes', { count: v.routes.length })}</summary>
                  <ul className="mt-1 space-y-0.5 font-mono text-subtle">{v.routes.map(r => <li key={r.pageId + r.path}>{r.path}</li>)}</ul>
                </details>
                <MobileMeta>
                  <span>{formatDate(v.createdAt)}</span>
                  <span>{t('site.versions.filesCount', { count: v.fileCount })}</span>
                </MobileMeta>
              </div>
            ),
          },
          { key: 'date', header: t('site.versions.date'), className: 'hidden sm:table-cell', render: v => <span className="text-xs text-muted whitespace-nowrap">{formatDate(v.createdAt)}</span> },
          { key: 'author', header: t('site.versions.author'), className: 'hidden md:table-cell', render: v => <span className="text-xs text-muted">{v.createdBy ?? NONE}</span> },
          { key: 'files', header: t('site.versions.files'), className: 'hidden md:table-cell', render: v => <span className="text-xs text-muted whitespace-nowrap">{v.fileCount}</span> },
          { key: 'engine', header: t('site.versions.engine'), className: 'hidden lg:table-cell', render: v => <span className="text-xs text-muted whitespace-nowrap">{v.engineVersion}</span> },
          {
            key: 'actions',
            header: '',
            className: ACTIONS_COL,
            render: v => (
              <RowActions
                label={t('site.versions.actionsFor', { number: v.number })}
                items={[
                  ...(can.publish && !v.active ? [{ key: 'activate', label: t('site.versions.activate'), ariaLabel: `${t('site.versions.activate')} ${t('site.versions.version', { number: v.number })}`, disabled: busy !== null, onClick: () => activate(v) }] : []),
                  ...(can.admin ? [{ key: 'export', label: t('site.versions.export'), ariaLabel: `${t('site.versions.export')} ${t('site.versions.version', { number: v.number })}`, loading: busy === `export:${v.id}`, disabled: busy !== null, onClick: () => void exportZip(v) }] : []),
                  ...(can.admin ? [{
                    key: 'delete', label: t('site.versions.delete'), ariaLabel: `${t('site.versions.delete')} ${t('site.versions.version', { number: v.number })}`, tone: 'danger' as const,
                    disabled: v.active || busy !== null, title: v.active ? t('site.versions.deleteActive') : undefined, onClick: () => remove(v),
                  }] : []),
                ]}
              />
            ),
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      <Modal
        open={warned !== null}
        onClose={() => setWarned(null)}
        title={t('site.versions.warningsTitle', { number: warned?.number ?? 0 })}
        actions={<button type="button" className={BUTTON} onClick={() => setWarned(null)}>{t('site.publish.warningsClose')}</button>}
      >
        {warned && <BuildWarnings warnings={warned.warnings} label={t('site.versions.warningsList')} />}
      </Modal>
      {dialog}
    </div>
  );
}
