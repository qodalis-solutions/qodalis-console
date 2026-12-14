import { useState } from 'react';
import { Badge, EmptyState, ErrorState, Modal, Pagination, SkeletonTable, errorText, useApi, useAsync, useClampPage, useConfirm, useConsole, useQueryPaging } from '@qodalis/console-kit';
import { CHANNELS, createProvider, deleteProvider, getAllProviders, testProvider, updateProvider, type Channel, type Provider } from './api';
import { PROVIDER_TYPES, certificateUnverified, defaultSettings, endpointChanged, failoverOrder, isMasked, moveProvider, newProviderForm, nextPriority, providerFormFrom, providerInput, validateProvider, type ProviderForm } from './messagingView';
import { useI18n, type MessageKey } from './i18n';
import { BUTTON, CARD, Check, Field, INPUT, PRIMARY_BUTTON, TEXTAREA, Toolbar } from './ui';

/** The providers as rows, channel by channel in failover order: what the pager pages. */
function providerRows(providers: Provider[]) {
  return CHANNELS.flatMap(channel => failoverOrder(providers, channel).map((provider, index) => ({ channel, provider, index })));
}

type Target = { kind: 'add' } | { kind: 'edit'; provider: Provider };

/**
 * The providers per channel (`messaging:admin`). The order is the failover order: the first is the primary. Secrets
 * arrive masked and are sent only when typed. Providers added in code are shown and tested, not edited.
 */
export default function ProvidersTab() {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  // Every provider is loaded (the failover order spans the whole list); the pager pages the ordered rows
  const list = useAsync(() => getAllProviders(api), [api]);
  const paging = useQueryPaging();
  useClampPage(paging, list.data ? providerRows(list.data).length : undefined);
  const [target, setTarget] = useState<Target | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    try {
      await action();
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  if (list.loading && !list.data) return <SkeletonTable rows={3} columns={4} label={t('messaging.loading')} />;
  if (!list.data) return <ErrorState title={t('messaging.providers.loadFailed')} error={list.error} onRetry={list.refetch} />;
  const providers = list.data;
  const rows = providerRows(providers);
  const shown = rows.slice(paging.page * paging.pageSize, (paging.page + 1) * paging.pageSize);

  const test = (p: Provider) =>
    run(`test:${p.id}`, async () => {
      const result = await testProvider(api, p.id);
      if (result && result.ok === false) notify(t('messaging.providers.testFailed', { id: p.id, message: result.error ?? '' }), 'error');
      else notify(t('messaging.providers.testOk', { id: p.id }), 'success');
    });

  const move = (p: Provider, channel: Channel, direction: -1 | 1) =>
    run(`move:${p.id}`, async () => {
      for (const change of moveProvider(providers, p.id, channel, direction)) {
        const target = providers.find(x => x.id === change.id)!;
        if (target.readOnly) continue;
        await updateProvider(api, target.id, { priority: change.priority });
      }
      list.refresh();
    });

  const remove = (p: Provider) =>
    void confirm({
      title: t('messaging.providers.deleteTitle', { id: p.id }),
      message: t('messaging.providers.deleteMessage'),
      confirmLabel: t('messaging.delete'),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteProvider(api, p.id);
          notify(t('messaging.providers.deleted', { id: p.id }), 'success');
          list.refresh();
        } catch (err) {
          notify(errorText(err), 'error');
          throw err;
        }
      },
    });

  return (
    <div className="space-y-4">
      <Toolbar>
        <button type="button" className={PRIMARY_BUTTON} onClick={() => setTarget({ kind: 'add' })}>{t('messaging.providers.add')}</button>
        <span className="text-xs text-subtle">{t('messaging.providers.orderHint')}</span>
      </Toolbar>
      {providers.length === 0 && <EmptyState message={t('messaging.providers.empty')} />}
      {CHANNELS.map(channel => {
        const order = failoverOrder(providers, channel);
        const onPage = shown.filter(r => r.channel === channel);
        if (onPage.length === 0) return null;
        return (
          <section key={channel} className={`${CARD} p-3 space-y-2`} aria-label={t(`messaging.channel.${channel}` as MessageKey)}>
            <h3 className="text-sm font-medium text-heading">{t(`messaging.channel.${channel}` as MessageKey)}</h3>
            <ol className="divide-y divide-border/60">
              {onPage.map(({ provider: p, index: i }) => (
                <li key={p.id} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-2" data-testid={`provider-${channel}-${p.id}`}>
                  <span className="text-xs text-subtle w-5">{i + 1}.</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-heading">{p.id}</span>
                      <span className="text-xs text-muted font-mono">{p.type}</span>
                      {i === 0 && <Badge variant="info">{t('messaging.providers.primary')}</Badge>}
                      {!p.enabled && <Badge variant="neutral">{t('messaging.providers.disabled')}</Badge>}
                      {p.readOnly && <Badge variant="neutral">{t('messaging.providers.code')}</Badge>}
                      {p.error && <Badge variant="error">{t('messaging.providers.error')}</Badge>}
                      {certificateUnverified(p) && <Badge variant="warning">{t('messaging.providers.certUnverified')}</Badge>}
                    </div>
                    {p.error && <p className="text-xs text-error break-words" data-testid={`provider-error-${p.id}`}>{p.error}</p>}
                    <SettingsSummary provider={p} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={BUTTON} aria-label={t('messaging.providers.moveUp', { id: p.id })} disabled={busy !== null || i === 0 || p.readOnly} onClick={() => void move(p, channel, -1)}>↑</button>
                    <button type="button" className={BUTTON} aria-label={t('messaging.providers.moveDown', { id: p.id })} disabled={busy !== null || i === order.length - 1 || p.readOnly} onClick={() => void move(p, channel, 1)}>↓</button>
                    <button type="button" className={BUTTON} aria-label={`${t('messaging.providers.test')} ${p.id}`} disabled={busy !== null} onClick={() => void test(p)}>{t('messaging.providers.test')}</button>
                    {!p.readOnly && <button type="button" className={BUTTON} aria-label={`${t('messaging.edit')} ${p.id}`} disabled={busy !== null} onClick={() => setTarget({ kind: 'edit', provider: p })}>{t('messaging.edit')}</button>}
                    {!p.readOnly && <button type="button" className={`${BUTTON} text-error`} aria-label={`${t('messaging.delete')} ${p.id}`} disabled={busy !== null} onClick={() => remove(p)}>{t('messaging.delete')}</button>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        );
      })}
      <Pagination page={paging.page} pageSize={paging.pageSize} total={rows.length} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
      {target && (
        <ProviderDialog
          key={target.kind === 'edit' ? target.provider.id : '\0new'}
          target={target}
          priority={target.kind === 'edit' ? target.provider.priority : nextPriority(providers)}
          onClose={() => setTarget(null)}
          onSaved={id => {
            setTarget(null);
            notify(t('messaging.providers.saved', { id }), 'success');
            list.refresh();
          }}
        />
      )}
      {dialog}
    </div>
  );
}

/** Non-secret settings as `key: value`, secrets as the mask the server sent. */
function SettingsSummary({ provider }: { provider: Provider }) {
  const fields = PROVIDER_TYPES[provider.type]?.fields ?? [];
  const parts = fields.filter(f => f.type !== 'boolean' && provider.settings?.[f.key] !== undefined && provider.settings[f.key] !== '').map(f => `${f.key}: ${String(provider.settings[f.key]).slice(0, 60)}`);
  if (parts.length === 0) return null;
  return <p className="text-xs text-subtle break-all">{parts.join(' · ')}</p>;
}

function ProviderDialog({ target, priority, onClose, onSaved }: { target: Target; priority: number; onClose: () => void; onSaved: (id: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const editing = target.kind === 'edit' ? target.provider : null;
  const [form, setForm] = useState<ProviderForm>(editing ? providerFormFrom(editing) : newProviderForm());
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const problems = validateProvider(form, !!editing, editing ?? undefined);
  const broken = !!editing?.error;
  const resecret = !!editing && (broken || endpointChanged(form, editing));
  const spec = PROVIDER_TYPES[form.type];
  const set = (patch: Partial<ProviderForm>) => setForm(prev => ({ ...prev, ...patch }));
  const err = (key: string) => (showErrors && problems.includes(key) ? t('messaging.providers.invalid') : null);

  const changeType = (type: string) => set({ type, channels: PROVIDER_TYPES[type].channels.slice(0, 1), settings: defaultSettings(type) });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setShowErrors(true);
    if (problems.length > 0) return;
    setSaving(true);
    setError(null);
    try {
      const input = providerInput(form, priority, !!editing);
      if (editing) await updateProvider(api, editing.id, input);
      else await createProvider(api, input);
      onSaved(editing?.id ?? form.id.trim());
    } catch (e2) {
      setError(errorText(e2));
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={editing ? t('messaging.providers.editTitle', { id: editing.id }) : t('messaging.providers.addTitle')}
      actions={
        <>
          <button type="button" className={BUTTON} onClick={onClose}>{t('messaging.cancel')}</button>
          <button type="submit" form="messaging-provider-form" className={PRIMARY_BUTTON} disabled={saving}>{t('messaging.save')}</button>
        </>
      }
    >
      <form id="messaging-provider-form" onSubmit={submit} className="space-y-3" noValidate>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('messaging.providers.type')}>
            <select value={form.type} onChange={e => changeType(e.target.value)} className={INPUT} disabled={!!editing}>
              {Object.keys(PROVIDER_TYPES).map(type => <option key={type} value={type}>{type}</option>)}
            </select>
          </Field>
          {!editing && (
            <Field label={t('messaging.providers.id')} hint={t('messaging.providers.idHint')} error={err('id')}>
              <input value={form.id} onChange={e => set({ id: e.target.value })} className={INPUT} autoComplete="off" autoFocus />
            </Field>
          )}
        </div>
        <fieldset className="space-y-1">
          <legend className="text-xs text-muted">{t('messaging.providers.channels')}</legend>
          <div className="flex flex-wrap gap-x-6">
            {spec.channels.map(c => (
              <Check key={c} label={t(`messaging.channel.${c}` as MessageKey)} checked={form.channels.includes(c)} onChange={on => set({ channels: on ? [...form.channels, c] : form.channels.filter(x => x !== c) })} />
            ))}
          </div>
          {err('channels') && <p role="alert" className="text-xs text-error">{t('messaging.providers.invalid')}</p>}
        </fieldset>
        {resecret && <p role="status" data-testid="resecret" className="text-xs text-warning">{broken ? t('messaging.providers.secretBroken') : t('messaging.providers.endpointChanged')}</p>}
        {spec.fields.map(field => {
          const stored = editing?.settings?.[field.key];
          const placeholder = field.secret && editing && stored && isMasked(stored) ? `${String(stored)} · ${t('messaging.providers.keepSecret')}` : undefined;
          const label = t(`messaging.providers.field.${field.key}` as MessageKey);
          if (field.type === 'boolean') {
            return <Check key={field.key} label={label} checked={form.settings[field.key] !== 'false'} onChange={on => set({ settings: { ...form.settings, [field.key]: String(on) } })} />;
          }
          return (
            <Field key={field.key} label={resecret && field.secret && (stored || broken) ? `${label} *` : label} error={err(field.key)} hint={field.secret && editing && stored ? t('messaging.providers.secretHint') : undefined}>
              {field.type === 'select' ? (
                <select value={form.settings[field.key] ?? ''} onChange={e => set({ settings: { ...form.settings, [field.key]: e.target.value } })} className={INPUT}>
                  <option value="">—</option>
                  {field.options!.map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : field.type === 'textarea' ? (
                <textarea value={form.settings[field.key] ?? ''} onChange={e => set({ settings: { ...form.settings, [field.key]: e.target.value } })} rows={4} className={TEXTAREA} placeholder={placeholder} autoComplete="off" spellCheck={false} />
              ) : (
                <input
                  type={field.secret ? 'password' : 'text'}
                  value={form.settings[field.key] ?? ''}
                  onChange={e => set({ settings: { ...form.settings, [field.key]: e.target.value } })}
                  className={INPUT}
                  placeholder={placeholder}
                  autoComplete={field.secret ? 'new-password' : 'off'}
                  inputMode={field.type === 'number' ? 'numeric' : undefined}
                />
              )}
            </Field>
          );
        })}
        <Check label={t('messaging.providers.enabled')} checked={form.enabled} onChange={on => set({ enabled: on })} />
        {error && <p role="alert" className="text-xs text-error break-words">{error}</p>}
      </form>
    </Modal>
  );
}
