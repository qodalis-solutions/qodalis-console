import { useState } from 'react';
import {
  DataTable, EmptyState, ErrorState, Pagination, SkeletonTable, SkeletonText,
  useApi, useAsync, useClampPage, useConfirm, useConsole, useQueryParams, useQueryPaging,
} from '@qodalis/console-kit';
import { errorMessage, getVersion, listVersions, restoreVersion } from './api';
import CodePreview from './builder/CodePreview';
import FlowGraph from './builder/FlowGraph';
import { NONE } from './flowParts';
import type { Abilities } from './flowsView';
import { useI18n } from './i18n';
import type { FlowDetail } from './types';
import { BUTTON } from './ui';

const PREFIX = 'v';

/**
 * The published versions of a flow, newest first (paged, `vpage` in the URL). A row selects a version (`?version=n`):
 * its graph and its code side by side, and "Restore to draft" (replaces the draft after a confirmation, then opens the
 * builder); not for a flow a source defines.
 */
export default function VersionsTab({ flow, can, open }: { flow: FlowDetail; can: Abilities; open: (to: string) => void }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const [params, setParams] = useQueryParams();
  const paging = useQueryPaging({ prefix: PREFIX });
  const selected = Number(params.get('version')) || null;
  const [restoring, setRestoring] = useState(false);
  const list = useAsync(() => listVersions(api, flow.id, { page: paging.page + 1, size: paging.pageSize }), [api, flow.id, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const version = useAsync(() => (selected ? getVersion(api, flow.id, selected) : Promise.resolve(null)), [api, flow.id, selected]);

  const select = (n: number | null) => setParams(prev => {
    const next = new URLSearchParams(prev);
    if (n) next.set('version', String(n));
    else next.delete('version');
    return next;
  });

  const restore = async (n: number) => {
    const ok = await confirm({
      title: t('flows.versions.restore.title', { version: n }),
      message: t('flows.versions.restore.message', { version: n }),
      confirmLabel: t('flows.versions.restore.confirm'),
      cancelLabel: t('flows.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setRestoring(true);
    try {
      await restoreVersion(api, flow.id, n);
      notify(t('flows.versions.restore.done', { version: n }), 'success');
      open(`/${encodeURIComponent(flow.id)}/edit`);
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setRestoring(false);
    }
  };

  const canRestore = can.edit && flow.origin !== 'code';

  return (
    <div className="space-y-4">
      {list.loading && !list.data ? (
        <SkeletonTable rows={4} columns={4} label={t('flows.loading')} />
      ) : !list.data ? (
        <ErrorState title={t('flows.versions.loadFailed')} error={list.error} onRetry={list.refetch} />
      ) : (
        <>
          <DataTable
            data={list.data.items}
            keyExtractor={v => String(v.version)}
            onRowClick={v => select(v.version)}
            emptyMessage={<EmptyState message={t('flows.versions.empty')} />}
            columns={[
              {
                key: 'version',
                header: t('flows.versions.col.version'),
                render: v => (
                  <button type="button" aria-pressed={selected === v.version} onClick={e => { e.stopPropagation(); select(v.version); }} className={`font-mono text-sm rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${selected === v.version ? 'font-semibold text-heading' : 'text-text hover:underline'}`}>
                    {t('flows.versions.name', { version: v.version })}
                  </button>
                ),
              },
              { key: 'note', header: t('flows.versions.col.note'), render: v => <span className="text-sm text-text">{v.note || <span className="text-subtle">{NONE}</span>}</span> },
              { key: 'at', header: t('flows.versions.col.publishedAt'), className: 'hidden sm:table-cell', render: v => <span className="text-xs text-muted whitespace-nowrap">{formatDate(v.publishedAt)}</span> },
              { key: 'by', header: t('flows.versions.col.publishedBy'), className: 'hidden md:table-cell', render: v => <span className="text-xs text-muted">{v.publishedBy ?? NONE}</span> },
            ]}
          />
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </>
      )}

      {selected && (
        <section aria-label={t('flows.versions.name', { version: selected })} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-medium text-heading">{t('flows.versions.name', { version: selected })}</h4>
            <button type="button" className={`ml-auto ${BUTTON}`} onClick={() => select(null)}>{t('flows.versions.close')}</button>
            {can.edit && (
              <button type="button" className={BUTTON} disabled={!canRestore || restoring} title={flow.origin === 'code' ? t('flows.versions.restore.code') : undefined} onClick={() => void restore(selected)}>
                {t('flows.versions.restore.button')}
              </button>
            )}
          </div>
          {version.error ? (
            <ErrorState title={t('flows.versions.loadFailed')} error={version.error} onRetry={version.refetch} />
          ) : !version.data || version.data.version !== selected ? (
            <SkeletonText lines={6} label={t('flows.loading')} />
          ) : (
            <>
            <p className="text-xs text-subtle">{t('flows.versions.metaNote')}</p>
            <div className="grid gap-3 lg:grid-cols-2">
              <FlowGraph definition={version.data.definition} className="h-[24rem]" />
              <CodePreview name={flow.name} title={flow.title} description={flow.description} definition={version.data.definition} label={t('flows.versions.code', { version: selected })} />
            </div>
            </>
          )}
        </section>
      )}
      {dialog}
    </div>
  );
}
