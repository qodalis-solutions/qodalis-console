import { useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { API_PAGE_SIZES, Badge, ErrorState, Pagination, Select, Spinner, getSecretActivity, useAsync } from '@qodalis/console-kit';
import type { ActivityKind, EffectiveRule, SecretActivityItem, SecretUsage } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';
import { useSearchPaging } from '../../../hooks/useSearchPaging';
import { useI18n } from '../../../i18n';
import { ConsumerLink, parseConsumer, type Consumer } from './consumers';

const SMALL = 'px-2 py-1 text-xs rounded-md bg-control hover:bg-control-hover text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50';

/** Who may do what with the secret: the rules that apply, each with where it comes from. Read-only here. */
export function AccessTab({ rules, onOpenFolderRules }: { rules: readonly EffectiveRule[]; onOpenFolderRules?: (path: string) => void }) {
  const { t } = useI18n();
  if (rules.length === 0) return <p className="text-xs text-subtle">{t('vaultAdmin.noRules')}</p>;
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted">{t('vaultAdmin.accessIntro')}</p>
      <ul aria-label={t('vaultAdmin.rules')} className="space-y-2">
        {rules.map((rule, index) => (
          <li key={index} className="rounded-lg border border-border px-3 py-2 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted">{t(`vaultAdmin.kind_${rule.subject.kind}`)}</span>
              <span className="font-mono text-heading break-all">{rule.subject.id}</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {rule.actions.map(action => <Badge key={action} variant="info">{t(`vaultAdmin.action_${action}`)}</Badge>)}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
              {rule.origin.kind === 'folder' ? (
                <>
                  <span>{t('vaultAdmin.inheritedFrom', { path: rule.origin.path || t('vault.allSecrets') })}</span>
                  {onOpenFolderRules && <button type="button" className={SMALL} aria-label={t('vaultAdmin.rulesOf', { path: rule.origin.path || t('vault.allSecrets') })} onClick={() => onOpenFolderRules(rule.origin.path)}>{t('vaultAdmin.openRules')}</button>}
                </>
              ) : <span>{t('vaultAdmin.setHere')}</span>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const KIND_ALL = 'all';
const KINDS = [KIND_ALL, 'audit', 'usage'] as const;

function Event({ item }: { item: Extract<SecretActivityItem, { kind: 'audit' }> }) {
  const { t, formatRelative, formatDate } = useI18n();
  const known = ['create', 'update', 'reveal', 'restore', 'rotate', 'delete', 'rules', 'import', 'export', 'rekey', 'mount'] as const;
  const event = known.find(name => name === item.event);
  const label = event ? t(`vaultAdmin.event_${event}`) : item.event;
  const details = Object.entries(item.details ?? {}).filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value));
  return (
    <li className="rounded-lg border border-border px-3 py-2 space-y-1">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge variant="neutral">{t('vaultAdmin.kindChange')}</Badge>
        <span className="font-medium text-heading">{label}</span>
        {item.actor && <span className="text-text">{item.actor}</span>}
        <time dateTime={item.at} title={formatDate(item.at)} className="text-muted">{formatRelative(item.at)}</time>
      </div>
      {details.length > 0 && <p className="text-[11px] text-muted break-words">{details.map(([key, value]) => `${key}: ${String(value)}`).join(' · ')}</p>}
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
