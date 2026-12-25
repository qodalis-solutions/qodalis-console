import { useState } from 'react';
import {
  Badge, DataTable, EmptyState, ErrorState, ExtensionLink, NoAccessState, PageHeader, Pagination, SearchBox, SkeletonTable,
  useApi, useAsync, useClampPage, useConfirm, useConsole, useLiveReload, useQueryPaging, type ButtonGroupItem,
} from '@qodalis/console-kit';
import { deleteAction, errorCode, errorMessage, listActions } from '../api';
import { NONE } from '../flowParts';
import type { Abilities } from '../flowsView';
import { useI18n } from '../i18n';
import { kindOf, type ActionListItem } from '../types';
import { BUTTON, MobileMeta, PRIMARY_BUTTON, RowActions, Toolbar, Trunc } from '../ui';
import { DEFAULT_GROUP } from './actionForm';

/** The names of the flows an `in_use` answer lists (`flows`: names or `{ name }`). */
function usedBy(err: unknown): string[] {
  const flows = (err as { body?: { flows?: unknown } }).body?.flows;
  return Array.isArray(flows) ? flows.map(f => (typeof f === 'string' ? f : String((f as { name?: unknown })?.name ?? ''))).filter(Boolean) : [];
}

/**
 * `/x/flows/actions`: the custom actions (spec section 7a), searched and paged by the server; Edit, Duplicate and Delete by
 * permission (an action from code is read-only). Deleting an action a flow uses names the flows and offers "Delete anyway".
 */
export default function ActionsPage({ params, go, can, open }: { params: URLSearchParams; go: (patch: Record<string, string | undefined>) => void; can: Abilities; open: (to: string) => void }) {
  const { t, formatRelative, formatDate } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const q = params.get('q') ?? '';
  const paging = useQueryPaging();
  const list = useAsync(() => listActions(api, { q, page: paging.page + 1, size: paging.pageSize }), [api, q, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  useLiveReload('flow:action-*', list.refresh, { delay: 1000 });
  const [busy, setBusy] = useState<string | null>(null);
  if (!can.read) return <NoAccessState permission="flows:read" />;

  const remove = async (action: ActionListItem) => {
    const ok = await confirm({ title: t('flows.actions.delete.title', { name: action.name }), message: t('flows.actions.delete.message'), confirmLabel: t('flows.actions.delete.confirm'), cancelLabel: t('flows.cancel'), tone: 'danger' });
    if (!ok) return;
    setBusy(action.id);
    try {
      try {
        await deleteAction(api, action.id);
      } catch (err) {
        if (errorCode(err) !== 'in_use') throw err;
        const flows = usedBy(err);
        const forced = await confirm({
          title: t('flows.actions.delete.inUseTitle', { name: action.name }),
          message: `${flows.length > 0 ? t('flows.actions.delete.inUse', { flows: flows.join(', ') }) : errorMessage(err)}`,
          confirmLabel: t('flows.actions.delete.force'),
          cancelLabel: t('flows.cancel'),
          tone: 'danger',
        });
        if (!forced) return;
        await deleteAction(api, action.id, true);
      }
      notify(t('flows.actions.delete.done', { name: action.name }), 'success');
      list.refresh();
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const rowActions = (action: ActionListItem) => {
    const items: ButtonGroupItem[] = [];
    const href = `/actions/${encodeURIComponent(action.name)}`;
    if (can.edit && action.origin !== 'code') items.push({ key: 'edit', label: t('flows.actions.edit'), ariaLabel: `${t('flows.actions.edit')}: ${action.name}`, onClick: e => { e.stopPropagation(); open(href); } });
    if (can.edit) items.push({ key: 'duplicate', label: t('flows.actions.duplicate'), ariaLabel: `${t('flows.actions.duplicate')}: ${action.name}`, onClick: e => { e.stopPropagation(); open(`/actions/new?from=${encodeURIComponent(action.name)}`); } });
    if (can.edit && action.origin !== 'code') items.push({ key: 'delete', label: t('flows.actions.delete'), ariaLabel: `${t('flows.actions.delete')}: ${action.name}`, tone: 'danger', disabled: busy === action.id, onClick: e => { e.stopPropagation(); void remove(action); } });
    return <RowActions label={t('flows.action.label', { name: action.name })} items={items} />;
  };

  const newButton = can.edit ? <button type="button" className={PRIMARY_BUTTON} onClick={() => open('/actions/new')}>{t('flows.actions.new')}</button> : undefined;
  const kindText = (a: ActionListItem) => { const k = kindOf(a); return k ? t(`flows.actions.kind.${k}` as const) : a.definition?.run?.type ?? NONE; };

  return (
    <>
      <PageHeader title={t('flows.actions.title')} subtitle={t('flows.actions.subtitle')} actions={<ExtensionLink to="/" className={BUTTON}>{t('flows.back')}</ExtensionLink>} />
      <div className="p-4 sm:p-6 space-y-3">
        <Toolbar>
          {newButton}
          <SearchBox value={q} onApply={v => go({ q: v || undefined })} label={t('flows.filter.search')} />
          {q && <button type="button" className={BUTTON} onClick={() => go({ q: undefined })}>{t('flows.filter.clear')}</button>}
        </Toolbar>
        {list.loading && !list.data ? (
          <SkeletonTable rows={5} columns={5} label={t('flows.loading')} />
        ) : !list.data ? (
          <ErrorState title={t('flows.actions.list.loadFailed')} error={list.error} onRetry={list.refetch} />
        ) : (
          <>
            <DataTable
              data={list.data.items}
              keyExtractor={a => a.id}
              onRowClick={a => open(`/actions/${encodeURIComponent(a.name)}`)}
              emptyMessage={<EmptyState message={q ? t('flows.actions.list.noMatch') : t('flows.actions.list.empty')} action={q ? undefined : newButton} />}
              columns={[
                {
                  key: 'name',
                  header: t('flows.col.name'),
                  render: a => (
                    <div className="min-w-0">
                      <ExtensionLink to={`/actions/${encodeURIComponent(a.name)}`} onClick={e => e.stopPropagation()} className="font-mono text-sm font-medium text-heading hover:underline whitespace-nowrap">{a.name}</ExtensionLink>
                      <MobileMeta>
                        <span>{kindText(a)}</span>
                        {a.origin === 'code' && <Badge variant="info">{t('flows.origin.code')}</Badge>}
                      </MobileMeta>
                    </div>
                  ),
                },
                { key: 'title', header: t('flows.col.title'), className: 'hidden sm:table-cell', render: a => (a.title ? <Trunc text={a.title} className="text-sm text-text" /> : <span className="text-xs text-subtle">{NONE}</span>) },
                { key: 'group', header: t('flows.actions.col.group'), className: 'hidden md:table-cell whitespace-nowrap', render: a => <span className="text-xs text-muted">{a.group || DEFAULT_GROUP}</span> },
                { key: 'kind', header: t('flows.actions.col.kind'), className: 'hidden sm:table-cell whitespace-nowrap', render: a => <span className="text-xs text-muted">{kindText(a)}</span> },
                { key: 'permissions', header: t('flows.actions.col.permissions'), className: 'hidden xl:table-cell', render: a => ((a.permissions ?? a.definition?.permissions)?.length ? <Trunc text={(a.permissions ?? a.definition?.permissions ?? []).join(', ')} className="text-xs font-mono text-muted" /> : <span className="text-xs text-subtle">{NONE}</span>) },
                { key: 'updated', header: t('flows.actions.col.updated'), className: 'hidden lg:table-cell whitespace-nowrap', render: a => (a.updatedAt ? <span className="text-xs text-muted" title={formatDate(a.updatedAt)}>{formatRelative(a.updatedAt)}</span> : <span className="text-xs text-subtle">{NONE}</span>) },
                { key: 'origin', header: t('flows.col.origin'), className: 'hidden md:table-cell whitespace-nowrap', render: a => (a.origin === 'code' ? <Badge variant="info">{t('flows.origin.code')}</Badge> : <Badge variant="neutral">{t('flows.origin.console')}</Badge>) },
                { key: 'actions', header: '', className: 'w-px whitespace-nowrap', render: a => <div onClick={e => e.stopPropagation()}>{rowActions(a)}</div> },
              ]}
            />
            <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
          </>
        )}
      </div>
      {dialog}
    </>
  );
}
