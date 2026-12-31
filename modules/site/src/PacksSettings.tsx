import { Badge, EmptyState, ErrorState, Pagination, SkeletonTable, Switch, useApi, useAsync, useClampPage, useConsole, useQueryPaging } from '@qodalis/console-kit';
import { useState } from 'react';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { ListTable, NameCell, Screen, SectionHeader } from './layout';
import { getBlockPacks, runsScripts, setBlockPackDisabled, type BlockPackItem } from './packsApi';
import type { TabProps } from './SitePanel';
import ShareConsoleWarning from './ShareConsoleWarning';
import { CARD, Trunc } from './ui';

/**
 * Settings → Plugin blocks: the block packs other plugins gave the builder (the Weather block, say): the pack, its plugin, how many blocks, and a badge when its blocks run a script for visitors.
 * Read-only; a switch appears for a pack when the server offers one (`disabled` in its item).
 */
export default function PacksSettings({ can, site, open }: TabProps) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const errorText = useErrorText();
  const paging = useQueryPaging();
  const list = useAsync(() => getBlockPacks(api, { page: paging.page + 1, size: paging.pageSize }), [api, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const [busy, setBusy] = useState<string | null>(null);

  const toggle = async (pack: BlockPackItem, on: boolean) => {
    setBusy(pack.id);
    try {
      await setBlockPackDisabled(api, pack.id, !on);
      void list.refresh();
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  if (list.loading && !list.data) return <SkeletonTable rows={3} columns={4} label={t('site.packs.loading')} />;
  if (!list.data) return <ErrorState title={t('site.packs.loadFailed')} error={list.error} onRetry={list.refetch} />;

  return (
    <Screen width="list">
      <section aria-label={t('site.nav.packs')} className={`${CARD} space-y-4 p-5`}>
        <SectionHeader title={t('site.nav.packs')} description={t('site.packs.hint')} />
        <ShareConsoleWarning site={site} onOpen={() => open('address')} />
        {!can.admin && list.data.items.some(p => typeof p.disabled === 'boolean') && <p role="note" data-testid="packs-readonly" className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">{t('site.packs.needsAdmin')}</p>}
        <ListTable
          data={list.data.items}
          keyExtractor={p => p.id}
          emptyMessage={<EmptyState message={t('site.packs.empty')} detail={t('site.packs.emptyHint')} />}
          columns={[
            {
              key: 'name',
              header: t('site.packs.name'),
              render: p => (
                <NameCell meta={<><span>{t('site.packs.plugin', { plugin: p.plugin })}</span><span>{t('site.packs.blockCount', { count: p.blocks.length })}</span></>}>
                  <span className="font-medium text-heading">{p.name}</span>
                  {runsScripts(p) && <Badge variant="info">{t('site.packs.scripts')}</Badge>}
                </NameCell>
              ),
            },
            { key: 'plugin', header: t('site.packs.pluginCol'), className: 'hidden sm:table-cell', render: p => <span className="font-mono text-xs text-muted">{p.plugin}</span> },
            { key: 'blocks', header: t('site.packs.blocksCol'), className: 'hidden md:table-cell', render: p => <Trunc text={p.blocks.map(b => b.name).join(', ') || '—'} className="text-xs text-muted" max="max-w-[18rem]" /> },
            {
              key: 'on',
              header: t('site.packs.on'),
              render: p => (typeof p.disabled === 'boolean'
                ? <Switch checked={!p.disabled} disabled={!can.admin || busy === p.id} title={can.admin ? undefined : t('site.packs.needsAdmin')} aria-label={t('site.packs.switch', { name: p.name })} label={<span className="sr-only">{t('site.packs.switch', { name: p.name })}</span>} onChange={on => void toggle(p, on)} />
                : <Badge variant="success" dot>{t('site.packs.available')}</Badge>),
            },
          ]}
        />
        <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      </section>
    </Screen>
  );
}
