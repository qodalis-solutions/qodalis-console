import { useState } from 'react';
import { DataTable, EmptyState, ErrorState, Pagination, SkeletonTable, useApi, useAsync, useClampPage, useConfirm, useConsole, useQueryPaging } from '@qodalis/console-kit';
import { deleteDataset, errorBody, getDatasets, type Dataset, type Paged } from './api';
import DatasetDialog from './DatasetDialog';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { ACTIONS_COL, MobileMeta, PRIMARY_BUTTON, RowActions, Toolbar, Trunc } from './ui';

type Loaded = { page: Paged<Dataset> } | { noExplorer: true };

/** The data sets (`site:admin`): queries on data explorer sources offered as collections. Without the data explorer plugin the section is an explanation. */
export default function DatasetsView({ onChanged }: { onChanged?: () => void } = {}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const paging = useQueryPaging({ prefix: 'ds' });
  // The refusal 409 `no_data_explorer` comes back as a value (useAsync keeps only an error's message)
  const list = useAsync(async (): Promise<Loaded> => {
    try {
      return { page: await getDatasets(api, { page: paging.page + 1, size: paging.pageSize }) };
    } catch (err) {
      if (errorBody(err)?.code === 'no_data_explorer') return { noExplorer: true };
      throw err;
    }
  }, [api, paging.page, paging.pageSize]);
  const page = list.data && 'page' in list.data ? list.data.page : undefined;
  useClampPage(paging, page?.total);
  const [target, setTarget] = useState<{ kind: 'new' } | { kind: 'edit'; dataset: Dataset } | null>(null);
  const [noExplorer, setNoExplorer] = useState(false);

  const remove = (d: Dataset) =>
    void confirm({
      title: t('site.data.datasetDeleteTitle', { name: d.name }),
      message: t('site.data.datasetDeleteMessage'),
      confirmLabel: t('site.data.datasetDelete'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteDataset(api, d.id);
          notify(t('site.data.datasetDeleted'), 'success');
          list.refetch();
          onChanged?.();
        } catch (err) {
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });

  let body;
  if (noExplorer || (list.data && 'noExplorer' in list.data)) {
    body = (
      <div role="note" className="space-y-1 text-sm bg-control rounded-lg p-4">
        <p className="font-medium text-heading">{t('site.data.noExplorerTitle')}</p>
        <p className="text-xs text-muted">{t('site.data.noExplorerHint')}</p>
      </div>
    );
  } else if (list.loading && !list.data) body = <SkeletonTable rows={3} columns={4} label={t('site.data.datasetsLoading')} />;
  else if (!page) body = <ErrorState title={t('site.data.datasetsFailed')} error={list.error} onRetry={list.refetch} />;
  else {
    body = (
      <>
        <Toolbar>
          <button type="button" className={PRIMARY_BUTTON} onClick={() => setTarget({ kind: 'new' })}>{t('site.data.datasetNew')}</button>
        </Toolbar>
        <DataTable
          data={page.items}
          keyExtractor={d => d.id}
          emptyMessage={<EmptyState message={t('site.data.datasetsEmpty')} detail={t('site.data.datasetsEmptyHint')} />}
          columns={[
            {
              key: 'name',
              header: t('site.data.datasetName'),
              render: d => (
                <div className="min-w-0">
                  <Trunc text={d.name} className="text-sm text-heading" />
                  <MobileMeta>
                    <span className="font-mono">{d.id}</span>
                    <span>{d.source}</span>
                  </MobileMeta>
                </div>
              ),
            },
            { key: 'id', header: t('site.data.datasetId'), className: 'hidden sm:table-cell', render: d => <span className="font-mono text-xs">{d.id}</span> },
            { key: 'source', header: t('site.data.datasetSource'), className: 'hidden sm:table-cell', render: d => <span className="text-xs">{d.source}</span> },
            { key: 'fields', header: t('site.data.datasetFields'), className: 'hidden md:table-cell', render: d => <span className="text-xs">{d.fields.length}</span> },
            { key: 'key', header: t('site.data.datasetKey'), className: 'hidden md:table-cell', render: d => <span className="font-mono text-xs">{d.keyField ?? ''}</span> },
            {
              key: 'actions',
              header: '',
              className: ACTIONS_COL,
              render: d => (
                <RowActions
                  label={t('site.data.datasetActions', { name: d.name })}
                  items={[
                    { key: 'edit', label: t('site.data.datasetEdit'), ariaLabel: `${t('site.data.datasetEdit')} ${d.name}`, onClick: () => setTarget({ kind: 'edit', dataset: d }) },
                    { key: 'delete', label: t('site.data.datasetDelete'), ariaLabel: `${t('site.data.datasetDelete')} ${d.name}`, tone: 'danger' as const, onClick: () => remove(d) },
                  ]}
                />
              ),
            },
          ]}
        />
        <Pagination page={paging.page} pageSize={paging.pageSize} total={page.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      </>
    );
  }

  return (
    <section aria-label={t('site.data.datasets')} className="space-y-3">
      <header>
        <h2 className="text-sm font-medium text-heading">{t('site.data.datasets')}</h2>
        <p className="text-xs text-muted">{t('site.data.datasetsHint')}</p>
      </header>
      {body}
      {target && (
        <DatasetDialog
          dataset={target.kind === 'edit' ? target.dataset : undefined}
          onClose={() => setTarget(null)}
          onNoExplorer={() => {
            setTarget(null);
            setNoExplorer(true);
          }}
          onSaved={(_saved, created) => {
            setTarget(null);
            notify(t(created ? 'site.data.datasetCreated' : 'site.data.datasetSaved'), 'success');
            list.refetch();
            onChanged?.();
          }}
        />
      )}
      {dialog}
    </section>
  );
}
