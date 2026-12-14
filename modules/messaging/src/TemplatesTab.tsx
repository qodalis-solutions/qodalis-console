import { Badge, DataTable, EmptyState, ErrorState, Pagination, SkeletonTable, useApi, useAsync, useClampPage, useQueryPaging } from '@qodalis/console-kit';
import { getTemplates, type Template } from './api';
import { useI18n, type MessageKey } from './i18n';
import { MobileMeta, Trunc } from './ui';
import type { Go } from './LogTab';

/** The templates (per key, channel and language): plugin defaults and admin overrides; a row opens the editor. */
export default function TemplatesTab({ go }: { go: Go }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const paging = useQueryPaging();
  const list = useAsync(() => getTemplates(api, { page: paging.page + 1, size: paging.pageSize }), [api, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  if (list.loading && !list.data) return <SkeletonTable rows={4} columns={5} label={t('messaging.loading')} />;
  if (!list.data) return <ErrorState title={t('messaging.templates.loadFailed')} error={list.error} onRetry={list.refetch} />;
  const open = (tpl: Template) => go({ edit: tpl.key, editChannel: tpl.channel, editLanguage: tpl.language });
  const badge = (tpl: Template) => <Badge variant={tpl.isDefault ? 'neutral' : 'info'}>{tpl.isDefault ? t('messaging.templates.default') : t('messaging.templates.customised')}</Badge>;
  return (
    <>
    <DataTable
      data={list.data.items}
      keyExtractor={tpl => `${tpl.key}/${tpl.channel}/${tpl.language}`}
      onRowClick={open}
      emptyMessage={<EmptyState message={t('messaging.templates.empty')} />}
      columns={[
        {
          key: 'key',
          header: t('messaging.templates.key'),
          render: tpl => (
            <div className="min-w-0">
              <Trunc text={tpl.key} className="font-mono text-xs font-medium text-heading" max="max-w-[16rem] sm:max-w-[24rem]" />
              <MobileMeta>{badge(tpl)}<span>{t(`messaging.channel.${tpl.channel}` as MessageKey)} · {tpl.language}</span></MobileMeta>
            </div>
          ),
        },
        { key: 'channel', header: t('messaging.col.channel'), className: 'hidden sm:table-cell', render: tpl => <span className="text-xs text-muted">{t(`messaging.channel.${tpl.channel}` as MessageKey)}</span> },
        { key: 'language', header: t('messaging.templates.language'), className: 'hidden sm:table-cell', render: tpl => <span className="text-xs text-muted">{tpl.language}</span> },
        { key: 'state', header: t('messaging.templates.state'), className: 'hidden sm:table-cell', render: badge },
        { key: 'version', header: t('messaging.templates.version'), className: 'hidden md:table-cell', render: tpl => <span className="text-xs text-muted">v{tpl.version}</span> },
        { key: 'updated', header: t('messaging.templates.updated'), className: 'hidden lg:table-cell', render: tpl => <span className="text-xs text-muted whitespace-nowrap">{tpl.updatedAt ? `${formatDate(tpl.updatedAt)}${tpl.updatedBy ? ` · ${tpl.updatedBy}` : ''}` : '—'}</span> },
      ]}
    />
    <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
    </>
  );
}
