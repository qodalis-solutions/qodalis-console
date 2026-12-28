import { useCallback, useState } from 'react';
import {
  Badge, DataTable, EmptyState, ErrorState, Pagination, SearchBox, SidePanel, SkeletonTable, useAsync, useClampPage, useConfirm, useConsole, useQueryPaging,
} from '@qodalis/console-kit';
import { deleteManagedSource, listManagedSources, type ManagedSource, type SourceType } from './api';
import { useI18n } from './i18n';
import { AddSourceDialog } from './AddSourceDialog';
import { SourceDialog } from './SourceDialog';

const BUTTON = 'px-2.5 py-1 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/**
 * Manage sources: the stored and code sources in a side panel, paged (the pager is in the URL), each with its state (an
 * error says why the source could not be opened). A stored source can be edited and deleted; one from code or from a
 * plugin is read-only. `onChanged` runs after a change, so the page reloads the sources it queries.
 */
export function SourcesPanel({ types, existing = [], onClose, onChanged }: { types: readonly SourceType[]; existing?: readonly string[]; onClose: () => void; onChanged: () => void | Promise<unknown> }) {
  const { t } = useI18n();
  const { fetch } = useConsole();
  const { confirm, dialog } = useConfirm();
  const paging = useQueryPaging({ prefix: 'sources' });
  const { page, pageSize } = paging;
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<ManagedSource | 'new' | null>(null);
  const fetcher = useCallback(() => listManagedSources(fetch, { page: page + 1, size: pageSize, q: q || undefined }), [fetch, page, pageSize, q]);
  const list = useAsync(fetcher, [fetcher]);
  useClampPage(paging, list.data?.total);
  const changed = async () => { await onChanged(); void list.refresh(); };

  const remove = (row: ManagedSource) => confirm({
    title: t('sources.deleteTitle', { name: row.name }),
    message: t('sources.deleteMessage'),
    confirmLabel: t('sources.deleteConfirm'),
    cancelLabel: t('sources.cancel'),
    tone: 'danger',
    onConfirm: async () => {
      await deleteManagedSource(fetch, row.name);
      await changed();
    },
  });

  return (
    <>
      <SidePanel
        open
        onClose={onClose}
        title={t('sources.manageTitle')}
        width="lg"
        actions={types.length > 0 ? <button type="button" className={BUTTON} onClick={() => setEditing('new')}>{t('sources.pickerAdd').replace(/…$/, '')}</button> : undefined}
      >
        <div className="space-y-3">
          <SearchBox value={q} onApply={value => { setQ(value); paging.setPage(0); }} label={t('sources.search')} />
          {list.loading && !list.data ? (
            <SkeletonTable rows={4} columns={3} />
          ) : !list.data ? (
            <ErrorState title={t('sources.loadFailed')} error={list.error} onRetry={list.refetch} />
          ) : (
            <>
              <DataTable
                data={list.data.items}
                keyExtractor={row => row.name}
                emptyMessage={<EmptyState message={q ? t('sources.noMatch', { q }) : t('sources.noManaged')} />}
                columns={[
                  {
                    key: 'name', header: t('sources.colName'),
                    render: (row: ManagedSource) => (
                      <div className="min-w-0">
                        <span className="inline-flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-heading break-all">{row.name}</span>
                          {row.origin === 'code' && <Badge variant="neutral">{t('sources.fromCode')}</Badge>}
                          {row.origin === 'plugin' && <Badge variant="neutral">{t('sources.fromPlugin')}</Badge>}
                        </span>
                        <p className="text-[11px] text-subtle break-words">{[row.type, row.connection].filter(Boolean).join(' · ')}</p>
                        {row.state === 'error' && row.message && <p role="alert" className="text-[11px] text-error break-words">{row.message}</p>}
                      </div>
                    ),
                  },
                  {
                    key: 'state', header: t('sources.colState'), className: 'w-px whitespace-nowrap',
                    render: (row: ManagedSource) => <Badge variant={row.state === 'ready' ? 'success' : 'error'} dot>{t(row.state === 'ready' ? 'sources.stateReady' : 'sources.stateError')}</Badge>,
                  },
                  {
                    key: 'actions', header: t('sources.colActions'), className: 'w-px whitespace-nowrap',
                    render: (row: ManagedSource) => (row.origin === 'stored' ? (
                      <span className="inline-flex items-center gap-2">
                        <button type="button" className={BUTTON} aria-label={t('sources.editFor', { name: row.name })} onClick={() => setEditing(row)}>{t('sources.edit')}</button>
                        <button type="button" className={`${BUTTON} text-error`} aria-label={t('sources.deleteFor', { name: row.name })} onClick={() => void remove(row)}>{t('sources.delete')}</button>
                      </span>
                    ) : <span className="text-[11px] text-subtle" title={t('sources.readOnlyOrigin')}>{t('sources.readOnly')}</span>),
                  },
                ]}
              />
              <Pagination page={page} pageSize={pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
            </>
          )}
        </div>
      </SidePanel>
      {editing === 'new' && <AddSourceDialog types={types} existing={existing} onSaved={changed} onClose={() => setEditing(null)} />}
      {editing && editing !== 'new' && <SourceDialog types={types} source={editing} onSaved={changed} onClose={() => setEditing(null)} />}
      {dialog}
    </>
  );
}
