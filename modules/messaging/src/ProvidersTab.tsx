import { useState } from 'react';
import { Badge, EmptyState, ErrorState, FormDialog, FormField, Pagination, SelectField, SkeletonTable, errorText, useApi, useAsync, useClampPage, useConfirm, useConsole, useForm, useFormErrorText, useQueryPaging, type FormState, Switch } from '@qodalis/console-kit';
import { CHANNELS, createProvider, deleteProvider, getAllProviders, testProvider, updateProvider, type Channel, type Provider } from './api';
import { PROVIDER_TYPES, certificateUnverified, defaultSettings, endpointChanged, failoverOrder, isMasked, moveProvider, newProviderForm, nextPriority, providerFormFrom, providerInput, validateProvider, type ProviderForm } from './messagingView';
import { useI18n, type MessageKey } from './i18n';
import { BUTTON, CARD, Check, INPUT, PRIMARY_BUTTON, TEXTAREA, Toolbar } from './ui';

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
            <ol className="divide-y divide-border">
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

/** Every setting key of every provider type: the form holds the settings of the chosen type as flat fields. */
const SETTING_KEYS = [...new Set(Object.values(PROVIDER_TYPES).flatMap(spec => spec.fields.map(f => f.key)))];

interface ProviderValues {
  id: string;
  type: string;
  channels: Channel[];
  enabled: boolean;
  [setting: string]: unknown;
}

const blankSettings = (): Record<string, string> => Object.fromEntries(SETTING_KEYS.map(key => [key, '']));

const toValues = (form: ProviderForm): ProviderValues => ({ id: form.id, type: form.type, channels: form.channels, enabled: form.enabled, ...blankSettings(), ...form.settings });

/** The settings of the chosen type, as the module's form model that validateProvider and providerInput work on. */
function toForm(values: ProviderValues): ProviderForm {
  const settings: Record<string, string> = {};
  for (const field of PROVIDER_TYPES[values.type]?.fields ?? []) settings[field.key] = String(values[field.key] ?? '');
  return { id: values.id, type: values.type, channels: values.channels, enabled: values.enabled, settings };
}

/** A server refusal names a setting as `settings.host`: the form's fields are the bare setting keys. */
function flattenServerField(err: unknown): unknown {
  const e = err as { status?: number; error?: string; message?: string; body?: { field?: unknown } } | null;
  const field = e?.body?.field;
  if (!e || typeof field !== 'string' || !field.startsWith('settings.')) return err;
  return { status: e.status, error: e.error, message: e.message, body: { ...e.body, field: field.slice('settings.'.length) } };
}

function ProviderDialog({ target, priority, onClose, onSaved }: { target: Target; priority: number; onClose: () => void; onSaved: (id: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const errorMessage = useFormErrorText();
  const editing = target.kind === 'edit' ? target.provider : null;
  const [initial] = useState(() => toValues(editing ? providerFormFrom(editing) : newProviderForm()));
  const form: FormState<ProviderValues> = useForm<ProviderValues>({
    initial,
    // The rules of the chosen type (required settings, whole-number port, secrets asked again) are validateProvider's
    validate: values => {
      const out: Record<string, { key: 'formRequired' } | { key: 'formInteger' } | string> = {};
      const spec = PROVIDER_TYPES[values.type];
      for (const key of validateProvider(toForm(values), !!editing, editing ?? undefined)) {
        const field = spec?.fields.find(f => f.key === key);
        const blank = String(values[key] ?? '').trim() === '';
        if (key === 'id') out[key] = blank ? { key: 'formRequired' } : t('messaging.providers.invalid');
        else if (field?.type === 'number' && !blank) out[key] = { key: 'formInteger' };
        else out[key] = { key: 'formRequired' };
      }
      return out;
    },
  });
  const values = form.values;
  const current = toForm(values);
  const broken = !!editing?.error;
  const resecret = !!editing && (broken || endpointChanged(current, editing));
  const spec = PROVIDER_TYPES[values.type];

  // The index signature of ProviderValues is `unknown`, which hides its text fields from SelectField's key type
  const textForm = form as unknown as FormState<Record<string, string>>;
  const changeType = (type: string) => form.setValues({ type, channels: PROVIDER_TYPES[type].channels.slice(0, 1), ...blankSettings(), ...defaultSettings(type) });
  const setSetting = (key: string, value: string) => form.setValue(key, value);

  const save = async (v: ProviderValues) => {
    try {
      const input = providerInput(toForm(v), priority, !!editing);
      if (editing) await updateProvider(api, editing.id, input);
      else await createProvider(api, input);
    } catch (err) {
      throw flattenServerField(err);
    }
    onSaved(editing?.id ?? v.id.trim());
  };

  const labels: Record<string, string> = { id: t('messaging.providers.id'), channels: t('messaging.providers.channels'), type: t('messaging.providers.type') };
  for (const field of spec.fields) labels[field.key] = t(`messaging.providers.field.${field.key}` as MessageKey);
  const channelsError = form.visibleError('channels');

  return (
    <FormDialog
      onClose={onClose}
      size="lg"
      title={editing ? t('messaging.providers.editTitle', { id: editing.id }) : t('messaging.providers.addTitle')}
      form={form}
      onSubmit={save}
      labels={labels}
      submitLabel={t('messaging.save')}
      cancelLabel={t('messaging.cancel')}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField form={textForm} name="type" label={t('messaging.providers.type')} disabled={!!editing} onValueChange={changeType} options={Object.keys(PROVIDER_TYPES).map(type => ({ value: type, label: type }))} />
        {!editing && (
          <FormField form={form} name="id" label={t('messaging.providers.id')} hint={t('messaging.providers.idHint')}>
            {p => <input {...p} className={INPUT} autoComplete="off" autoFocus />}
          </FormField>
        )}
      </div>
      <fieldset className="space-y-1">
        <legend className="text-xs text-muted">{t('messaging.providers.channels')}</legend>
        <div className="flex flex-wrap gap-x-6">
          {spec.channels.map(c => (
            <Check
              key={c}
              label={t(`messaging.channel.${c}` as MessageKey)}
              checked={values.channels.includes(c)}
              onChange={on => {
                form.touch('channels');
                form.setValue('channels', on ? [...values.channels, c] : values.channels.filter(x => x !== c));
              }}
            />
          ))}
        </div>
        {channelsError !== undefined && <p role="alert" className="text-xs text-error">{errorMessage(channelsError)}</p>}
      </fieldset>
      {resecret && <p role="status" data-testid="resecret" className="text-xs text-warning">{broken ? t('messaging.providers.secretBroken') : t('messaging.providers.endpointChanged')}</p>}
      {spec.fields.map(field => {
        const stored = editing?.settings?.[field.key];
        const placeholder = field.secret && editing && stored && isMasked(stored) ? `${String(stored)} · ${t('messaging.providers.keepSecret')}` : undefined;
        const label = t(`messaging.providers.field.${field.key}` as MessageKey);
        if (field.type === 'boolean') {
          return <Switch key={field.key} label={label} checked={values[field.key] !== 'false'} onChange={on => setSetting(field.key, String(on))} />;
        }
        return (
          field.type === 'select' ? (
            <SelectField key={field.key} form={textForm} name={field.key} label={label} hint={field.secret && editing && stored ? t('messaging.providers.secretHint') : undefined} options={[{ value: '', label: '—' }, ...field.options!.map(o => ({ value: o, label: o }))]} />
          ) : (
          <FormField key={field.key} form={form} name={field.key} label={label} required={resecret && !!field.secret && (!!stored || broken)} hint={field.secret && editing && stored ? t('messaging.providers.secretHint') : undefined}>
            {p => field.type === 'textarea' ? (
              <textarea {...p} rows={4} className={TEXTAREA} placeholder={placeholder} autoComplete="off" spellCheck={false} />
            ) : (
              <input {...p} type={field.secret ? 'password' : 'text'} className={INPUT} placeholder={placeholder} autoComplete={field.secret ? 'new-password' : 'off'} inputMode={field.type === 'number' ? 'numeric' : undefined} />
            )}
          </FormField>
          )
        );
      })}
      <Switch label={t('messaging.providers.enabled')} checked={values.enabled} onChange={on => form.setValue('enabled', on)} />
    </FormDialog>
  );
}
