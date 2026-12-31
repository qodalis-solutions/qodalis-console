import { useState } from 'react';
import { Badge, EmptyState, ErrorState, Modal, Pagination, SkeletonTable, downloadBlob, useApi, useAsync, useClampPage, useConfirm, useConsole, useQueryPaging } from '@qodalis/console-kit';
import { activateVersion, deleteVersion, errorBody, exportVersion, getVersions, isCode, type SiteVersion } from './api';
import BuildWarnings from './BuildWarnings';
import { useI18n } from './i18n';
import { useErrorText } from './errors';
import type { TabProps } from './SitePanel';
import { ACTIONS_COL, BUTTON, RowActions, Trunc } from './ui';
import { Icon } from './icons';
import { ListTable, NameCell, RelTime, Screen, useRelative } from './layout';

const NONE = '—';

/** The published versions of the site: the active one marked; activate (`site:publish`), export and delete (`site:admin`). */
export default function VersionsTab({ site, can, go, reloadSite, open }: TabProps) {
  const { t } = useI18n();
  const ago = useRelative();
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
          // the version holds scripts that differ from the site's now: only someone who may manage scripts can bring it back
          if (isCode(err, 'scripts_differ', 403)) {
            const scripts = ((errorBody(err) as { scripts?: Array<{ name: string; kind?: string; change?: string }> } | null)?.scripts ?? []).map(s => s.name).filter(Boolean);
            notify(scripts.length > 0 ? t('site.versions.scriptsDiffer', { scripts: scripts.join(', ') }) : t('site.versions.scriptsDifferNoList'), 'error');
          } else {
            notify(errorText(err), 'error');
          }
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
    <Screen width="list">
      <ListTable
        data={list.data.items}
        keyExtractor={v => v.id}
        emptyMessage={<EmptyState message={t('site.versions.empty')} action={<button type="button" className={BUTTON} onClick={() => go({ tab: undefined })}>{t('site.versions.toPages')}</button>} />}
        columns={[
          {
            key: 'number',
            header: t('site.versions.number'),
            render: v => (
              <>
              <NameCell meta={<><span>{ago(v.createdAt)}</span><span>{t('site.versions.filesCount', { count: v.fileCount })}</span></>}>
                <span className="font-medium text-heading whitespace-nowrap">{t('site.versions.version', { number: v.number })}</span>
                {v.active && <Badge variant="success">{t('site.versions.active')}</Badge>}
                {!!v.warnings?.length && (
                  <button
                    type="button"
                    className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    aria-label={`${t('site.versions.warningsShow')}: ${t('site.versions.warningsBadge', { count: v.warnings.length })}`}
                    onClick={() => setWarned(v)}
                  >
                    <Badge variant="warning">{t('site.versions.warningsBadge', { count: v.warnings.length })}</Badge>
                  </button>
                )}
              </NameCell>
              <VersionDetails version={v} />
              </>
            ),
          },
          { key: 'date', header: t('site.versions.date'), className: 'hidden sm:table-cell', render: v => <RelTime iso={v.createdAt} /> },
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
                items={can.publish && !v.active ? [{ key: 'activate', label: t('site.versions.activate'), ariaLabel: `${t('site.versions.activate')} ${t('site.versions.version', { number: v.number })}`, disabled: busy !== null, onClick: () => activate(v) }] : []}
                overflow={can.admin ? [
                  { key: 'export', label: t('site.versions.export'), disabled: busy !== null, onSelect: () => void exportZip(v) },
                  { key: 'delete', label: t('site.versions.delete'), tone: 'danger', disabled: v.active || busy !== null, title: v.active ? t('site.versions.deleteActive') : undefined, onSelect: () => remove(v) },
                ] : []}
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
        {warned && <BuildWarnings warnings={warned.warnings} label={t('site.versions.warningsList')} onOpen={open} />}
      </Modal>
      {dialog}
    </Screen>
  );
}

/** The second line of a version: its note, and a small "7 pages" button that opens the list of its pages (a chevron, as the Address screen's Advanced). */
function VersionDetails({ version: v }: { version: SiteVersion }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-1 text-xs text-muted">
      <div className="flex min-w-0 items-center gap-2">
        {v.note && <><Trunc text={v.note} max="max-w-[16rem] xl:max-w-[26rem]" /><span aria-hidden="true">·</span></>}
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="inline-flex shrink-0 items-center gap-1 rounded hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Icon name="chevron" className={`h-3 w-3 transition-transform ${open ? 'rotate-90' : ''}`} />
          {t('site.versions.routes', { count: v.routes.length })}
        </button>
      </div>
      {open && <ul className="mt-1 space-y-0.5 font-mono text-subtle">{v.routes.map(r => <li key={r.pageId + r.path}>{r.path}</li>)}</ul>}
    </div>
  );
}
