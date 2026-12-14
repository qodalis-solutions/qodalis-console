import { useState } from 'react';
import { DataTable, EmptyState, ErrorState, FormField, Modal, Pagination, SkeletonTable, SubmitButton, pageSlice, required, useAsync, useClampPage, useConfirm, useConsole, useForm, useQueryPaging } from '@qodalis/console-kit';
import { addRegistry, getRegistries, removeRegistry, testRegistry, updateRegistry, type Registry } from './api';
import { useAction, useApi, useDocker } from './DockerContext';
import { NONE } from './format';
import { useI18n } from './i18n';
import { BUTTON, INPUT, MobileMeta, PRIMARY_BUTTON, ACTIONS_COL, RowActions, Toolbar, Trunc } from './ui';

/** The add (`server` undefined) or edit (a row) dialog; the password is never pre-filled and cleared when the dialog closes. */
type Target = { kind: 'add' } | { kind: 'edit'; registry: Registry };

/** Registries (`docker:admin`): the private registries' logins. Passwords are write-only: sent once, never listed. */
export default function RegistriesTab() {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { host, can } = useDocker();
  const { notify } = useConsole();
  const list = useAsync(() => getRegistries(api), [api]);
  // Few by nature and answered whole: paged over the loaded rows
  const paging = useQueryPaging({ prefix: 'reg' });
  useClampPage(paging, list.data?.registries.length);
  const { confirm, dialog } = useConfirm();
  const { busy, run } = useAction();
  const [target, setTarget] = useState<Target | null>(null);

  const test = async (r: Registry) => {
    let result: { ok: boolean; message: string } | undefined;
    if (!(await run(`test:${r.server}`, async () => void (result = await testRegistry(api, r.server, host))))) return;
    if (result?.ok) notify(t('docker.reg.testOk', { server: r.server }), 'success');
    else notify(t('docker.reg.testFailed', { server: r.server, message: result?.message ?? '' }), 'error');
  };

  const remove = (r: Registry) =>
    void confirm({
      title: t('docker.reg.removeTitle', { server: r.server }),
      message: t('docker.reg.removeMessage'),
      confirmLabel: t('docker.action.remove'),
      tone: 'danger',
      onConfirm: async () => {
        if (await run(`rm:${r.server}`, () => removeRegistry(api, r.server), t('docker.removed', { name: r.server }))) list.refresh();
      },
    });

  if (list.loading && !list.data) return <SkeletonTable rows={3} columns={5} label={t('docker.loading')} />;
  if (!list.data) return <ErrorState title={t('docker.loadFailed')} error={list.error} onRetry={list.refetch} />;

  return (
    <div className="space-y-3">
      {can.admin && (
        <Toolbar>
          <button type="button" className={PRIMARY_BUTTON} onClick={() => setTarget({ kind: 'add' })}>{t('docker.reg.add')}</button>
        </Toolbar>
      )}
      <DataTable
        data={pageSlice(list.data.registries, paging.page, paging.pageSize)}
        keyExtractor={r => r.server}
        defaultSort={{ key: 'server', direction: 'asc' }}
        emptyMessage={<EmptyState message={can.admin ? `${t('docker.reg.empty')} ${t('docker.reg.emptyHint')}` : t('docker.reg.empty')} />}
        columns={[
          {
            key: 'server',
            header: t('docker.reg.server'),
            sortValue: r => r.server,
            render: r => (
              <div>
                <Trunc text={r.server} className="font-medium font-mono text-xs" max="max-w-[14rem] xl:max-w-[24rem]" />
                <MobileMeta><span>{r.username}</span></MobileMeta>
              </div>
            ),
          },
          { key: 'username', header: t('docker.reg.username'), className: 'hidden sm:table-cell', sortValue: r => r.username, render: r => <Trunc text={r.username} /> },
          { key: 'addedBy', header: t('docker.reg.addedBy'), className: 'hidden md:table-cell', render: r => <Trunc text={r.addedBy || NONE} /> },
          { key: 'updated', header: t('docker.reg.updated'), className: 'hidden lg:table-cell', sortValue: r => r.updatedAt, render: r => <span className="text-xs text-muted whitespace-nowrap">{r.updatedAt ? formatDate(r.updatedAt) : NONE}</span> },
          {
            key: 'actions',
            header: '',
            className: ACTIONS_COL,
            render: r =>
              can.admin ? (
                <RowActions
                  label={t('docker.actionsFor', { name: r.server })}
                  items={[
                    { key: 'test', label: t('docker.reg.test'), ariaLabel: `${t('docker.reg.test')} ${r.server}`, disabled: busy !== null, loading: busy === `test:${r.server}`, onClick: () => void test(r) },
                    { key: 'edit', label: t('docker.reg.edit'), ariaLabel: `${t('docker.reg.edit')} ${r.server}`, disabled: busy !== null, onClick: () => setTarget({ kind: 'edit', registry: r }) },
                  ]}
                  overflow={[{ key: 'rm', label: t('docker.action.remove'), tone: 'danger', disabled: busy !== null, onSelect: () => remove(r) }]}
                />
              ) : null,
          },
        ]}
      />
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.registries.length} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      {target && (
        <RegistryDialog
          key={target.kind === 'edit' ? target.registry.server : '\0new'}
          target={target}
          onClose={() => setTarget(null)}
          onSaved={server => {
            setTarget(null);
            notify(t('docker.reg.saved', { server }), 'success');
            list.refresh();
          }}
        />
      )}
      {dialog}
    </div>
  );
}

function RegistryDialog({ target, onClose, onSaved }: { target: Target; onClose: () => void; onSaved: (server: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { host } = useDocker();
  const editing = target.kind === 'edit' ? target.registry : null;
  const form = useForm({
    initial: { server: editing?.server ?? '', username: editing?.username ?? '', password: '' },
    rules: { server: editing ? [] : required(), username: required(), password: editing ? [] : required() },
  });

  const close = () => {
    form.setValue('password', '');
    onClose();
  };

  const submit = async ({ server, username, password }: { server: string; username: string; password: string }) => {
    if (editing) {
      await updateRegistry(api, editing.server, { username: username.trim(), ...(password ? { password } : {}) }, host);
    } else {
      await addRegistry(api, { server: server.trim(), username: username.trim(), password }, host);
    }
    form.setValue('password', '');
    onSaved(editing?.server ?? server.trim());
  };

  return (
    <Modal
      open
      onClose={close}
      title={editing ? t('docker.reg.editTitle', { server: editing.server }) : t('docker.reg.addTitle')}
      actions={
        <>
          <button type="button" className={BUTTON} onClick={close}>{t('docker.cancel')}</button>
          <SubmitButton form={form} labels={{ server: t('docker.reg.server'), username: t('docker.reg.username'), password: t('docker.reg.password') }} className={PRIMARY_BUTTON}>{t('docker.reg.testSave')}</SubmitButton>
        </>
      }
    >
      <form id={form.formId} onSubmit={form.handleSubmit(submit)} noValidate className="space-y-3">
        {!editing && (
          <FormField form={form} name="server" label={t('docker.reg.server')}>
            {p => <input {...p} placeholder={t('docker.eg', { value: 'ghcr.io' })} className={INPUT} autoFocus autoComplete="off" />}
          </FormField>
        )}
        <FormField form={form} name="username" label={t('docker.reg.username')}>
          {p => <input {...p} className={INPUT} autoComplete="off" />}
        </FormField>
        <FormField form={form} name="password" label={t('docker.reg.password')}>
          {p => <input {...p} type="password" placeholder={editing ? t('docker.reg.passwordKeep') : undefined} className={INPUT} autoComplete="new-password" />}
        </FormField>
        {form.submitError && <p role="alert" className="text-xs text-error break-words">{form.submitError}</p>}
      </form>
    </Modal>
  );
}
