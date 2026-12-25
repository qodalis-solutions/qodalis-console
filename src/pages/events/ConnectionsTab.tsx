import { EmptyState, ErrorState, Pagination, SkeletonTable } from '@qodalis/console-kit';
import Badge from '../../components/Badge';
import DataTable from '../../components/DataTable';
import { getEventConnections, getWsClientsPage, isNotFound, type EventConnection } from '../../api/events';
import { useApi } from '../../hooks/useApi';
import { useClampSearchPage, useSearchPaging } from '../../hooks/useSearchPaging';
import { useI18n } from '../../i18n';
import { useLiveReload } from '../../hooks/useLiveReload';
import type { WsClientInfo } from '../../types';

/** A socket of a server from before the redesign, in the shape of a connection. */
const fromClient = (c: WsClientInfo): EventConnection => ({ id: c.id, connectedAt: c.connectedAt, protocol: 1, address: c.remoteAddress });

/** Who is connected (`events:admin`): user, since when, address, protocol, subscriptions, sent and dropped; paged. An older server lists its sockets the old way. */
export default function ConnectionsTab() {
  const { t, formatDate, formatNumber } = useI18n();
  const paging = useSearchPaging({ prefix: 'conn' });
  const list = useApi(async () => {
    try {
      return await getEventConnections({ page: paging.page + 1, size: paging.pageSize });
    } catch (error) {
      if (!isNotFound(error)) throw error;
      const old = await getWsClientsPage({ page: paging.page + 1, size: paging.pageSize });
      return { items: old.items.map(fromClient), total: old.total };
    }
  }, [paging.page, paging.pageSize]);
  useClampSearchPage(paging, list.data?.total);
  useLiveReload('session:*', list.refresh);
  if (list.loading && !list.data) return <SkeletonTable rows={4} columns={6} />;
  if (!list.data) return <ErrorState title={t('eventsAdmin.connectionsFailed')} error={list.error} onRetry={list.refetch} />;
  const dash = (v: number | undefined) => (v === undefined ? '—' : formatNumber(v));
  return (
    <div className="space-y-3">
      <DataTable
        data={list.data.items}
        keyExtractor={c => c.id}
        emptyMessage={<EmptyState message={t('eventsAdmin.noConnections')} />}
        columns={[
          { key: 'user', header: t('eventsAdmin.colUser'), render: (c: EventConnection) => <span className="text-xs text-heading">{c.userName ?? c.userId ?? '—'}</span> },
          { key: 'since', header: t('eventsAdmin.colSince'), className: 'whitespace-nowrap', render: (c: EventConnection) => <span className="text-xs text-muted">{formatDate(c.connectedAt, { timeStyle: 'medium', dateStyle: 'short' })}</span> },
          { key: 'address', header: t('eventsAdmin.colAddress'), className: 'hidden sm:table-cell', render: (c: EventConnection) => <span className="font-mono text-xs text-muted">{c.address ?? '—'}</span> },
          { key: 'protocol', header: t('eventsAdmin.colProtocol'), render: (c: EventConnection) => <Badge variant={c.protocol === 2 ? 'success' : 'neutral'}>{c.protocol ? `v${c.protocol}` : '—'}</Badge> },
          { key: 'subs', header: t('eventsAdmin.colSubscriptions'), className: 'hidden md:table-cell', render: (c: EventConnection) => <span className="text-xs text-text">{dash(c.subscriptions)}</span> },
          { key: 'sent', header: t('eventsAdmin.colSent'), className: 'hidden md:table-cell', render: (c: EventConnection) => <span className="text-xs text-text">{dash(c.sent)}</span> },
          { key: 'dropped', header: t('eventsAdmin.colDropped'), className: 'hidden md:table-cell', render: (c: EventConnection) => (c.dropped ? <Badge variant="warning">{formatNumber(c.dropped)}</Badge> : <span className="text-xs text-subtle">{dash(c.dropped)}</span>) },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
    </div>
  );
}
