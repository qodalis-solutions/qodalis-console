import { useCallback, useState } from 'react';
import {
  Badge, ButtonGroup, ConfirmDialog, DataTable, DeleteIcon, EmptyState, ErrorState, Pagination, SearchBox, SkeletonTable,
  useApi, useAsync, useClampPage, useQueryPaging, useQueryParams,
} from '@qodalis/console-kit';
import Transcript from './Transcript';
import { deleteConversation, errorMessage, listConversations, withMessage, type ConversationInfo } from './api';
import { useI18n } from './i18n';

const STATE_VARIANT = { idle: 'neutral', running: 'info', waiting_approval: 'warning', restarting: 'warning', interrupted: 'error' } as const;

/** The person's conversations, newest first: paged with the pager in the URL (`?page=`, `?size=`), searched by title (`?q=`), opened to read and deleted after a confirmation. */
export default function HistoryTab() {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const [params, setParams] = useQueryParams();
  const paging = useQueryPaging();
  const query = params.get('q') ?? '';
  const { data, loading, error, refetch, refresh } = useAsync(() => withMessage(listConversations(api, { page: paging.page + 1, size: paging.pageSize, q: query })), [api, paging.page, paging.pageSize, query]);
  useClampPage(paging, data?.total);
  const [opened, setOpened] = useState<ConversationInfo | null>(null);
  const [deleting, setDeleting] = useState<ConversationInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // A new search starts from the first page
  const setQuery = useCallback((value: string) => setParams(prev => {
    const next = new URLSearchParams(prev);
    next.delete('page');
    if (value) next.set('q', value);
    else next.delete('q');
    return next;
  }), [setParams]);

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    setDeleteError(null);
    try {
      await deleteConversation(api, deleting.id);
      setDeleting(null);
      refresh();
    } catch (err) {
      setDeleteError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const items = data?.items ?? [];
  const columns = [
    {
      key: 'title',
      header: t('col.title'),
      render: (c: ConversationInfo) => (
        <button type="button" aria-label={t('history.open', { title: c.title || t('untitled') })} onClick={() => setOpened(c)} className="text-left text-sm text-accent hover:underline">
          {c.title || t('untitled')}
        </button>
      ),
    },
    { key: 'state', header: t('col.state'), render: (c: ConversationInfo) => <Badge variant={STATE_VARIANT[c.status] ?? 'neutral'}>{t(`state.${c.status}`)}</Badge> },
    { key: 'updated', header: t('col.updated'), render: (c: ConversationInfo) => <span className="whitespace-nowrap text-xs text-muted">{formatDate(c.updatedAt, { dateStyle: 'medium', timeStyle: 'short' })}</span> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      render: (c: ConversationInfo) => (
        <ButtonGroup
          label={t('history.rowActions', { title: c.title || t('untitled') })}
          labels="sm"
          items={[
            { key: 'delete', label: t('delete'), ariaLabel: t('history.delete', { title: c.title || t('untitled') }), icon: <DeleteIcon />, tone: 'danger', onClick: () => { setDeleteError(null); setDeleting(c); } },
          ]}
        />
      ),
    },
  ];

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={query} onApply={v => setQuery(v.trim())} label={t('history.search')} className="sm:!w-auto max-w-xs" />
        <button type="button" onClick={refetch} className="rounded-lg bg-control px-3 py-1.5 text-xs text-text hover:bg-control-hover">{t('refresh')}</button>
      </div>
      {loading && !data && <SkeletonTable rows={4} columns={columns.length} label={t('history.loading')} />}
      {error && <ErrorState title={t('history.error', { message: error })} onRetry={refetch} />}
      {data && items.length === 0 && !error && (
        <div role="status"><EmptyState className="rounded-xl border border-border bg-surface" message={query ? t('history.nothingFound') : t('history.none')} /></div>
      )}
      {data && items.length > 0 && <DataTable columns={columns} data={items} keyExtractor={c => c.id} />}
      {data && <Pagination page={paging.page} pageSize={paging.pageSize} total={data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />}

      {opened && <Transcript key={opened.id} conversation={opened} onClose={() => setOpened(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        tone="danger"
        title={t('history.deleteTitle')}
        message={deleting && t('history.deleteConfirm', { title: deleting.title || t('untitled') })}
        confirmLabel={t('delete')}
        busyLabel={t('deleting')}
        busy={busy}
        error={deleteError}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
