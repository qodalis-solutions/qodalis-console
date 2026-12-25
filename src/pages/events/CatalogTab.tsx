import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { EmptyState, ErrorState, Pagination, SearchBox, SkeletonTable } from '@qodalis/console-kit';
import Badge from '../../components/Badge';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import MonoPanel from '../../components/MonoPanel';
import { getEventCatalog, type EventCatalogItem } from '../../api/events';
import { useApi } from '../../hooks/useApi';
import { useClampSearchPage, useSearchPaging } from '../../hooks/useSearchPaging';
import { useI18n } from '../../i18n';

const json = (value: unknown) => JSON.stringify(value, null, 2) ?? '';

/** The event catalog: paged, searchable; a row opens the event's description, source, permission, schema and sample. */
export default function CatalogTab() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const paging = useSearchPaging({ prefix: 'catalog' });
  const q = params.get('cq') ?? '';
  const [open, setOpen] = useState<EventCatalogItem | null>(null);
  const apply = (v: string) => setParams(prev => {
    const next = new URLSearchParams(prev);
    if (v) next.set('cq', v);
    else next.delete('cq');
    next.delete('catalogpage');
    return next;
  }, { replace: true });
  const list = useApi(() => getEventCatalog({ page: paging.page + 1, size: paging.pageSize, q }), [paging.page, paging.pageSize, q]);
  useClampSearchPage(paging, list.data?.total);
  return (
    <div className="space-y-3">
      <SearchBox value={q} onApply={apply} label={t('eventsAdmin.catalogSearch')} />
      {list.loading && !list.data ? (
        <SkeletonTable rows={6} columns={4} />
      ) : !list.data ? (
        <ErrorState title={t('eventsAdmin.catalogFailed')} error={list.error} onRetry={list.refetch} />
      ) : (
        <>
          <DataTable
            data={list.data.items}
            keyExtractor={e => e.type}
            onRowClick={setOpen}
            emptyMessage={<EmptyState message={q ? t('eventsAdmin.catalogNoMatch') : t('eventsAdmin.catalogEmpty')} />}
            columns={[
              {
                key: 'type',
                header: t('eventsAdmin.colType'),
                render: (e: EventCatalogItem) => (
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={ev => { ev.stopPropagation(); setOpen(e); }} className="font-mono text-xs text-heading hover:underline">{e.type}</button>
                    {e.local && <Badge variant="neutral">{t('eventsAdmin.local')}</Badge>}
                  </div>
                ),
              },
              { key: 'description', header: t('eventsAdmin.colDescription'), className: 'hidden sm:table-cell', render: (e: EventCatalogItem) => <span className="text-xs text-muted">{e.description ?? ''}</span> },
              { key: 'group', header: t('eventsAdmin.colGroup'), className: 'hidden md:table-cell', render: (e: EventCatalogItem) => <span className="text-xs text-muted">{e.group ?? ''}</span> },
              { key: 'source', header: t('eventsAdmin.colSource'), className: 'hidden md:table-cell', render: (e: EventCatalogItem) => <span className="font-mono text-xs text-muted">{e.source ?? ''}</span> },
            ]}
          />
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </>
      )}
      {open && (
        <Modal open onClose={() => setOpen(null)} title={open.type} size="lg" actions={<button type="button" onClick={() => setOpen(null)} className="px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg">{t('eventsAdmin.close')}</button>}>
          <dl className="space-y-3 text-sm">
            {open.description && <p className="text-text">{open.description}</p>}
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
              {open.group && <div><dt className="text-subtle">{t('eventsAdmin.colGroup')}</dt><dd className="text-text">{open.group}</dd></div>}
              {open.source && <div><dt className="text-subtle">{t('eventsAdmin.colSource')}</dt><dd className="font-mono text-text">{open.source}</dd></div>}
              {open.permission && <div><dt className="text-subtle">{t('eventsAdmin.permission')}</dt><dd className="font-mono text-text">{open.permission}</dd></div>}
              <div className="flex gap-2 items-end">
                {open.local && <Badge variant="neutral">{t('eventsAdmin.local')}</Badge>}
                {open.publishable && <Badge variant="info">{t('eventsAdmin.publishable')}</Badge>}
              </div>
            </div>
            {open.schema !== undefined && <MonoPanel title={t('eventsAdmin.schema')} lines={json(open.schema).split('\n')} className="max-h-64" />}
            {open.sample !== undefined && <MonoPanel title={t('eventsAdmin.sample')} lines={json(open.sample).split('\n')} className="max-h-64" />}
          </dl>
        </Modal>
      )}
    </div>
  );
}
