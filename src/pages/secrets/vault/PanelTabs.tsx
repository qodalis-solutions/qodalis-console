import { useSearchParams } from 'react-router';
import { useCallback, useMemo } from 'react';
import { API_PAGE_SIZES, Badge, ErrorState, Pagination, Select, Spinner, SubmitButton, Switch, getSecretActivity, setSecretRules, useAsync, useForm } from '@qodalis/console-kit';
import type { ActivityKind, FormRules, Rule, SecretAccess, SecretActivityItem, SecretUsage } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';
import { useSearchPaging } from '../../../hooks/useSearchPaging';
import { useI18n } from '../../../i18n';
import { AccessCheck } from './AccessCheck';
import { ConsumerLink, parseConsumer, type Consumer } from './consumers';
import { InheritedRules, RuleRowsEditor, SubjectName, fromRows, incomplete, toRows, type RuleRow } from './RulesEditor';
import { useVaultErrorText } from './useVaultErrorText';
import { vaultError } from './vaultError';

type AccessValues = { inherit: boolean; rules: RuleRow[] };

/**
 * Who may do what with the secret. The rules that come from the folders above are listed read-only (each with its folder); the rules set
 * on the secret itself are edited here by those who hold `secrets:admin`, and whether the rules above count at all. Below, a tool to ask
 * the server what a subject may do.
 */
export function AccessTab({ name, access, canEdit, onChanged, onOpenFolderRules }: {
  name: string; access: SecretAccess; canEdit: boolean; onChanged: () => void; onOpenFolderRules?: (path: string) => void;
}) {
  const { t } = useI18n();
  const errorText = useVaultErrorText();
  const own = useMemo(() => access.rules.filter(rule => rule.origin.kind === 'secret'), [access]);
  const above = useMemo(() => access.rules.filter(rule => rule.origin.kind === 'folder'), [access]);
  const initial = useMemo<AccessValues>(() => ({ inherit: access.inherit, rules: toRows(own) }), [access.inherit, own]);
  const rules: FormRules<AccessValues> = { rules: ((rows: RuleRow[]) => (incomplete(rows) ? t('vaultAdmin.ruleIncomplete') : null)) as Rule<RuleRow[], AccessValues> };
  const form = useForm<AccessValues>({ initial, rules });
  const save = async (values: AccessValues) => {
    try {
      await setSecretRules(consoleKitApi, name, { rules: fromRows(values.rules), inherit: values.inherit });
      onChanged();
    } catch (e) {
      form.setSubmitError(errorText(vaultError(e)));
    }
  };
  const nothing = access.rules.length === 0;
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">{t('vaultAdmin.accessIntro')}</p>
      {nothing && <p className="text-xs text-subtle">{t('vaultAdmin.noRules')}</p>}
      <InheritedRules rules={above} onOpen={onOpenFolderRules} />
      {canEdit ? (
        <form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate className="space-y-3">
          <div className="space-y-2">
            <h3 className="text-xs font-medium text-heading">{t('vaultAdmin.secretRules')}</h3>
            <RuleRowsEditor emptyText={t('vaultAdmin.secretNoRules')} rows={form.values.rules} onChange={next => form.setValue('rules', next)} error={form.visibleError('rules') !== undefined ? String(form.visibleError('rules')) : undefined} />
          </div>
          <Switch className="text-xs" checked={form.values.inherit} onChange={on => form.setValue('inherit', on)} label={t('vaultAdmin.inherit')} />
          {access.cutAt && <p className="text-[11px] text-muted">{t('vaultAdmin.cutAt', { path: access.cutAt })}</p>}
          {form.submitError && <p role="alert" className="text-xs text-error break-words">{form.submitError}</p>}
          <SubmitButton form={form} requireDirty labels={{ rules: t('vaultAdmin.secretRules') }}>{t('vaultAdmin.saveRules')}</SubmitButton>
        </form>
      ) : own.length > 0 && (
        <ul aria-label={t('vaultAdmin.secretRules')} className="space-y-1.5">
          {own.map((rule, index) => (
            <li key={index} className="rounded-lg border border-border px-3 py-1.5 text-xs space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted">{t(`vaultAdmin.kind_${rule.subject.kind}`)}</span>
                <SubjectName subject={rule.subject} className="text-heading" />
                {rule.actions.map(action => <Badge key={action} variant="info">{t(`vaultAdmin.action_${action}`)}</Badge>)}
              </div>
              <p className="text-[11px] text-muted">{t('vaultAdmin.setHere')}</p>
            </li>
          ))}
        </ul>
      )}
      <AccessCheck name={name} />
    </div>
  );
}

const KIND_ALL = 'all';
const KINDS = [KIND_ALL, 'audit', 'usage'] as const;

function Event({ item }: { item: Extract<SecretActivityItem, { kind: 'audit' }> }) {
  const { t, formatRelative, formatDate } = useI18n();
  // The server names events `secrets.<what>` (`secrets.rotate`, `secrets.version.delete`, `secrets.folder.rename`); the text is looked up by what follows
  const known = ['create', 'set', 'update', 'reveal', 'restore', 'rotate', 'delete', 'rules', 'import', 'export', 'rekey', 'migrate', 'version_delete', 'folder_put', 'folder_rename', 'folder_delete', 'restore_file', 'import_item', 'export_item', 'restore_file_item'] as const;
  const event = known.find(name => `secrets.${name.replace(/_/g, '.')}` === item.event);
  const label = event ? t(`vaultAdmin.event_${event}`) : item.event;
  return (
    <li className="rounded-lg border border-border px-3 py-2 space-y-1">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge variant="neutral">{t('vaultAdmin.kindChange')}</Badge>
        <span className="font-medium text-heading">{label}</span>
        {item.inherited && item.folder !== undefined && <Badge variant="neutral">{t('vaultAdmin.fromFolder', { folder: item.folder })}</Badge>}
        {item.actor && <span className="text-text">{item.actor}</span>}
        <time dateTime={item.at} title={formatDate(item.at)} className="text-muted">{formatRelative(item.at)}</time>
      </div>
      {item.details && <p className="text-[11px] text-muted break-words">{item.details}</p>}
    </li>
  );
}

function Usage({ item }: { item: Extract<SecretActivityItem, { kind: 'usage' }> }) {
  const { t, formatRelative, formatDate } = useI18n();
  return (
    <li className="rounded-lg border border-border px-3 py-2 space-y-1">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge variant="success">{t('vaultAdmin.kindUse')}</Badge>
        <ConsumerLink consumer={parseConsumer(item.consumer)} />
        <span className="text-text">{t('vaultAdmin.usedTimes', { count: item.count })}</span>
      </div>
      <p className="text-[11px] text-muted">
        {item.firstUsedAt && <span>{t('vaultAdmin.firstUsed')} <time dateTime={item.firstUsedAt} title={formatDate(item.firstUsedAt)}>{formatRelative(item.firstUsedAt)}</time></span>}
        {item.firstUsedAt && item.lastUsedAt && ' · '}
        {item.lastUsedAt && <span>{t('vaultAdmin.lastUsed')} <time dateTime={item.lastUsedAt} title={formatDate(item.lastUsedAt)}>{formatRelative(item.lastUsedAt)}</time></span>}
      </p>
    </li>
  );
}

/** The log of the secret: the changes (audit) and the use per consumer, paged on the server, the kind and the page in the URL. */
export function ActivityTab({ name, env }: { name: string; env?: string }) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const paging = useSearchPaging({ prefix: 'a' });
  const kind: ActivityKind | undefined = params.get('akind') === 'audit' ? 'audit' : params.get('akind') === 'usage' ? 'usage' : undefined;
  const fetcher = useCallback(() => getSecretActivity(consoleKitApi, name, { kind, page: paging.page + 1, size: paging.pageSize, env }), [name, kind, paging.page, paging.pageSize, env]);
  const list = useAsync(fetcher, [fetcher]);
  const setKind = (value: string) => setParams(prev => {
    const next = new URLSearchParams(prev);
    if (value === 'audit' || value === 'usage') next.set('akind', value); else next.delete('akind');
    next.delete('apage');
    return next;
  }, { replace: true });
  const options = KINDS.map(value => ({ value, label: t(`vaultAdmin.show_${value}`) }));

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-xs text-muted">
        <Select label={t('vaultAdmin.show')} options={options} value={kind ?? KIND_ALL} onChange={setKind} width="auto" />
      </div>
      {list.loading && !list.data ? <div className="flex justify-center py-6"><Spinner /></div>
        : !list.data ? <ErrorState title={t('vaultAdmin.activityFailed')} error={list.error} onRetry={list.refetch} />
        : (
          <>
            {list.data.items.length === 0 ? <p className="text-xs text-subtle">{t('vaultAdmin.noActivity')}</p> : (
              <ul aria-label={t('vaultAdmin.activity')} className="space-y-2">
                {list.data.items.map((item, index) => (item.kind === 'usage' ? <Usage key={index} item={item} /> : <Event key={index} item={item} />))}
              </ul>
            )}
            <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={API_PAGE_SIZES} />
          </>
        )}
    </div>
  );
}

const asConsumer = (use: SecretUsage): Consumer => (use.kind === 'connection'
  ? { kind: 'connection', id: use.connection ?? '' }
  : { kind: 'setting', id: [use.provider, use.section, use.key].filter(Boolean).join('/') });

/** The settings and connections that point at the secret, each linking to where it is set. */
export function UsedByTab({ uses }: { uses: readonly SecretUsage[] }) {
  const { t } = useI18n();
  if (uses.length === 0) return <p className="text-xs text-subtle">{t('vaultAdmin.nothingUses')}</p>;
  return (
    <ul aria-label={t('vault.usedBy')} className="space-y-1.5 text-xs">
      {uses.map((use, index) => <li key={index} className="rounded-lg border border-border px-3 py-2"><ConsumerLink consumer={asConsumer(use)} /></li>)}
    </ul>
  );
}
