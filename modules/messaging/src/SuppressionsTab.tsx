import { useMemo, useState } from 'react';
import { Badge, DataTable, EmptyState, ErrorState, Modal, Pagination, Select, SkeletonTable, errorText, useApi, useAsync, useConfirm, useClampPage, useConsole, useQueryPaging } from '@qodalis/console-kit';
import { CHANNELS, SUPPRESSION_REASONS, addSuppression, getSuppressions, removeSuppression, type Channel, type Suppression, type SuppressionReason } from './api';
import { useI18n, type MessageKey } from './i18n';
import { ACTIONS_COL, BUTTON, DebouncedInput, Field, INPUT, MobileMeta, PRIMARY_BUTTON, RowActions, Toolbar, Trunc } from './ui';
import type { Go } from './LogTab';

/** The suppression list (`messaging:admin`): addresses nothing is sent to. Search and channel filter, add, remove. */
export default function SuppressionsTab({ params, go }: { params: URLSearchParams; go: Go }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const channel = params.get('channel') ?? '';
  const q = params.get('q') ?? '';
  const paging = useQueryPaging();
  const list = useAsync(() => getSuppressions(api, { channel, q, page: paging.page + 1, size: paging.pageSize }), [api, channel, q, paging.page, paging.pageSize]);
  useClampPage(paging, list.data?.total);
  const [adding, setAdding] = useState(false);
  const rows = useMemo(() => list.data?.items ?? [], [list.data]);

  const remove = (s: Suppression) =>
    void confirm({
      title: t('messaging.suppressions.removeTitle', { address: s.address }),
      message: t('messaging.suppressions.removeMessage'),
      confirmLabel: t('messaging.suppressions.remove'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await removeSuppression(api, s);
          notify(t('messaging.suppressions.removed', { address: s.address }), 'success');
          list.refresh();
        } catch (err) {
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });

  return (
    <div className="space-y-3">
      <Toolbar>
        <button type="button" className={PRIMARY_BUTTON} onClick={() => setAdding(true)}>{t('messaging.suppressions.add')}</button>
        <DebouncedInput value={q} onApply={v => go({ q: v.trim() || undefined })} label={t('messaging.suppressions.search')} className="sm:w-56" />
        <Select<string> label={t('messaging.filter.channel')} placeholder={t('messaging.filter.channel')} value={channel || null} onChange={v => go({ channel: v })} onClear={() => go({ channel: undefined })}
          options={CHANNELS.map(c => ({ value: c, label: t(`messaging.channel.${c}` as MessageKey) }))} />
      </Toolbar>
      {list.loading && !list.data ? (
        <SkeletonTable rows={4} columns={4} label={t('messaging.loading')} />
      ) : !list.data ? (
        <ErrorState title={t('messaging.suppressions.loadFailed')} error={list.error} onRetry={list.refetch} />
      ) : (
        <>
          <DataTable
            data={rows}
            keyExtractor={s => `${s.channel}/${s.address}`}
            emptyMessage={<EmptyState message={channel || q ? t('messaging.suppressions.noMatch') : t('messaging.suppressions.empty')} />}
            columns={[
              {
                key: 'address',
                header: t('messaging.suppressions.address'),
                render: s => (
                  <div className="min-w-0">
                    <Trunc text={s.address} className="font-medium text-heading" max="max-w-[16rem] sm:max-w-[22rem]" />
                    <MobileMeta><Badge variant="warning">{t(`messaging.suppressions.reason.${s.reason}` as MessageKey)}</Badge><span>{t(`messaging.channel.${s.channel}` as MessageKey)}</span></MobileMeta>
                  </div>
                ),
              },
              { key: 'channel', header: t('messaging.col.channel'), className: 'hidden sm:table-cell', render: s => <span className="text-xs text-muted">{t(`messaging.channel.${s.channel}` as MessageKey)}</span> },
              { key: 'reason', header: t('messaging.suppressions.reasonCol'), className: 'hidden sm:table-cell', render: s => <Badge variant="warning">{t(`messaging.suppressions.reason.${s.reason}` as MessageKey)}</Badge> },
              { key: 'detail', header: t('messaging.suppressions.detail'), className: 'hidden md:table-cell', render: s => <Trunc text={s.detail || '—'} className="text-xs text-muted" max="max-w-[18rem]" /> },
              { key: 'created', header: t('messaging.col.created'), className: 'hidden lg:table-cell', render: s => <span className="text-xs text-muted whitespace-nowrap">{s.createdAt ? formatDate(s.createdAt) : '—'}</span> },
              {
                key: 'actions',
                header: '',
                className: ACTIONS_COL,
                render: s => <RowActions label={t('messaging.actionsFor', { name: s.address })} items={[{ key: 'rm', label: t('messaging.suppressions.remove'), ariaLabel: `${t('messaging.suppressions.remove')} ${s.address}`, tone: 'danger', onClick: () => remove(s) }]} />,
              },
            ]}
          />
          <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
        </>
      )}
      {adding && (
        <AddDialog
          onClose={() => setAdding(false)}
          onSaved={address => {
            setAdding(false);
            notify(t('messaging.suppressions.added', { address }), 'success');
            list.refresh();
          }}
        />
      )}
      {dialog}
    </div>
  );
}

function AddDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (address: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const [channel, setChannel] = useState<Channel>('email');
  const [address, setAddress] = useState('');
  const [reason, setReason] = useState<SuppressionReason>('manual');
  const [detail, setDetail] = useState('');
  const [showError, setShowError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setShowError(true);
    if (!address.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await addSuppression(api, { channel, address: address.trim(), reason, ...(detail.trim() ? { detail: detail.trim() } : {}) });
      onSaved(address.trim());
    } catch (err) {
      setError(errorText(err));
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('messaging.suppressions.addTitle')}
      actions={
        <>
          <button type="button" className={BUTTON} onClick={onClose}>{t('messaging.cancel')}</button>
          <button type="submit" form="messaging-suppression-form" className={PRIMARY_BUTTON} disabled={saving}>{t('messaging.suppressions.add')}</button>
        </>
      }
    >
      <form id="messaging-suppression-form" onSubmit={submit} className="space-y-3" noValidate>
        <Field label={t('messaging.filter.channel')}>
          <select value={channel} onChange={e => setChannel(e.target.value as Channel)} className={INPUT}>{CHANNELS.map(c => <option key={c} value={c}>{t(`messaging.channel.${c}` as MessageKey)}</option>)}</select>
        </Field>
        <Field label={t('messaging.suppressions.address')} error={showError && !address.trim() ? t('messaging.suppressions.addressRequired') : null}>
          <input value={address} onChange={e => setAddress(e.target.value)} className={INPUT} autoComplete="off" autoFocus />
        </Field>
        <Field label={t('messaging.suppressions.reasonCol')}>
          <select value={reason} onChange={e => setReason(e.target.value as SuppressionReason)} className={INPUT}>{SUPPRESSION_REASONS.map(r => <option key={r} value={r}>{t(`messaging.suppressions.reason.${r}` as MessageKey)}</option>)}</select>
        </Field>
        <Field label={t('messaging.suppressions.detail')}><input value={detail} onChange={e => setDetail(e.target.value)} className={INPUT} autoComplete="off" /></Field>
        {error && <p role="alert" className="text-xs text-error break-words">{error}</p>}
      </form>
    </Modal>
  );
}
