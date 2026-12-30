import { useState } from 'react';
import { Badge, DataTable, EmptyState, ErrorState, FormDialog, FormField, Pagination, SkeletonTable, useApi, useAsync, useClampPage, useConfirm, useConsole, useForm, useQueryPaging } from '@qodalis/console-kit';
import { createRedirect, deleteRedirect, errorBody, getRedirects, type Redirect } from './api';
import { useI18n, type MessageKey } from './i18n';
import { hasField, useErrorText } from './errors';
import { MAX_FROM_PATH, MAX_TO_PATH, validateFromPath, validateToPath, type PathProblem } from './redirectsView';
import type { TabProps } from './SitePanel';
import { ACTIONS_COL, INPUT, MobileMeta, PRIMARY_BUTTON, RowActions, Toolbar, Trunc } from './ui';

/** The redirects of the site (paths that answer with a redirect): add and delete need `site:publish`; the automatic ones come from moved pages. */
export default function RedirectsTab({ site, can }: TabProps) {
  const { t, formatDate } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const paging = useQueryPaging();
  const list = useAsync(() => getRedirects(api, site.id, { page: paging.page + 1, size: paging.pageSize }), [api, site.id, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const [adding, setAdding] = useState(false);

  const remove = (r: Redirect) =>
    void confirm({
      title: t('site.redirects.deleteTitle', { path: r.fromPath }),
      message: t('site.redirects.deleteMessage'),
      confirmLabel: t('site.redirects.delete'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteRedirect(api, r.id);
          notify(t('site.redirects.deleted'), 'success');
          list.refresh();
        } catch (err) {
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });

  if (list.loading && !list.data) return <SkeletonTable rows={3} columns={4} label={t('site.redirects.loading')} />;
  if (!list.data) return <ErrorState title={t('site.redirects.loadFailed')} error={list.error} onRetry={list.refetch} />;

  return (
    <div className="space-y-3">
      {can.publish && (
        <Toolbar>
          <button type="button" className={PRIMARY_BUTTON} onClick={() => setAdding(true)}>{t('site.redirects.add')}</button>
        </Toolbar>
      )}
      <DataTable
        data={list.data.items}
        keyExtractor={r => r.id}
        emptyMessage={<EmptyState message={t('site.redirects.empty')} detail={t('site.redirects.emptyHint')} />}
        columns={[
          {
            key: 'from',
            header: t('site.redirects.from'),
            render: r => (
              <div className="min-w-0">
                <Trunc text={r.fromPath} className="font-mono text-sm text-heading" max="max-w-[14rem] xl:max-w-[24rem]" />
                <MobileMeta>
                  <span aria-hidden>→</span>
                  <Trunc text={r.toPath} className="font-mono" max="max-w-[12rem]" />
                  <Badge variant={r.auto ? 'info' : 'neutral'}>{r.auto ? t('site.redirects.auto') : t('site.redirects.manual')}</Badge>
                </MobileMeta>
              </div>
            ),
          },
          { key: 'to', header: t('site.redirects.to'), className: 'hidden sm:table-cell', render: r => <Trunc text={r.toPath} className="font-mono text-sm" max="max-w-[14rem] xl:max-w-[24rem]" /> },
          { key: 'type', header: t('site.redirects.type'), className: 'hidden sm:table-cell', render: r => <Badge variant={r.auto ? 'info' : 'neutral'}>{r.auto ? t('site.redirects.auto') : t('site.redirects.manual')}</Badge> },
          { key: 'created', header: t('site.redirects.created'), className: 'hidden md:table-cell', render: r => <span className="text-xs text-muted whitespace-nowrap">{formatDate(r.createdAt)}</span> },
          {
            key: 'actions',
            header: '',
            className: ACTIONS_COL,
            render: r => (
              <RowActions
                label={t('site.redirects.actionsFor', { path: r.fromPath })}
                items={can.publish ? [{ key: 'delete', label: t('site.redirects.delete'), ariaLabel: `${t('site.redirects.delete')} ${r.fromPath}`, tone: 'danger' as const, onClick: () => remove(r) }] : []}
              />
            ),
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      {adding && (
        <AddDialog
          siteId={site.id}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            notify(t('site.redirects.saved'), 'success');
            list.refresh();
          }}
        />
      )}
      {dialog}
    </div>
  );
}

function AddDialog({ siteId, onClose, onSaved }: { siteId: string; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const problem = (code: PathProblem | null, max: number) => (code ? t(`site.redirects.problem.${code}` as MessageKey, { max }) : null);
  const form = useForm({
    initial: { fromPath: '', toPath: '' },
    validate: v => ({ fromPath: problem(validateFromPath(v.fromPath), MAX_FROM_PATH), toPath: problem(validateToPath(v.toPath, v.fromPath), MAX_TO_PATH) }),
  });
  const save = async (v: { fromPath: string; toPath: string }) => {
    try {
      await createRedirect(api, siteId, { fromPath: v.fromPath, toPath: v.toPath });
      onSaved();
    } catch (err) {
      const body = errorBody(err);
      // A duplicate may come without a field: it is the "from" path
      if (body && (body.status === 409 || body.status === 400) && !body.field) {
        form.setServerError('fromPath', body.error || t('site.redirects.duplicate'));
        return;
      }
      if (hasField(err)) throw err;
      return void form.setSubmitError(errorText(err));
    }
  };
  return (
    <FormDialog onClose={onClose} title={t('site.redirects.addTitle')} form={form} onSubmit={save} labels={{ fromPath: t('site.redirects.from'), toPath: t('site.redirects.to') }} submitLabel={t('site.redirects.save')} cancelLabel={t('site.redirects.cancel')}>
      <FormField form={form} name="fromPath" label={t('site.redirects.from')} hint={t('site.redirects.fromHint')} required>
        {p => <input {...p} className={INPUT} autoFocus autoComplete="off" spellCheck={false} placeholder="/old-page" />}
      </FormField>
      <FormField form={form} name="toPath" label={t('site.redirects.to')} hint={t('site.redirects.toHint')} required>
        {p => <input {...p} className={INPUT} autoComplete="off" spellCheck={false} placeholder="/new-page" />}
      </FormField>
    </FormDialog>
  );
}
