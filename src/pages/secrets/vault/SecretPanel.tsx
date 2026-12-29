import { useCallback, useId, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import {
  API_PAGE_SIZES, Badge, ErrorState, Pagination, SidePanel, Spinner, Tabs, copyText, deleteSecret, deleteSecretVersion, downloadBlob, formatBytes, getSecret,
  getSecretAccess, getSecretMount, listSecretVersions, restoreSecretVersion, revealSecretField, revealSecretVersion, tabId, useAsync, useConfirm,
} from '@qodalis/console-kit';
import type { SecretFolder, SecretMount, SecretStatus, SecretSummary, SecretUsage, SecretVersion } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';
import { useExtensions } from '../../../context/ExtensionsContext';
import { useSearchPaging } from '../../../hooks/useSearchPaging';
import { useI18n } from '../../../i18n';
import { FieldRow } from './FieldRow';
import { AccessTab, ActivityTab, UsedByTab } from './PanelTabs';
import { RotateDialog } from './RotateDialog';
import { SecretWizard } from './SecretWizard';
import { STATUS_VARIANT, SecretTypeIcon, TYPE_FIELDS, TYPE_KEYS } from './typeCatalog';
import { useReveal } from './useReveal';
import { useVaultErrorText } from './useVaultErrorText';
import { vaultError, type VaultError } from './vaultError';

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const DANGER = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-error/15 text-error transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const SMALL = 'px-2 py-1 text-xs rounded-md bg-control hover:bg-control-hover text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50';

type Detail = Omit<SecretSummary, 'usedBy'> & { name: string; usedBy?: SecretUsage[] };
const usagePath = (use: SecretUsage) => [use.provider, use.section, use.key].filter(Boolean).join(' / ');

/** The date that decides a status, for its tooltip. */
export function statusDate(item: Pick<SecretSummary, 'status' | 'expiresAt' | 'rotationDueAt'>): string | undefined {
  return item.status === 'overdue' ? item.rotationDueAt : item.expiresAt ?? item.rotationDueAt;
}

export function StatusBadge({ item }: { item: Pick<SecretSummary, 'status' | 'expiresAt' | 'rotationDueAt' | 'readable'> }) {
  const { t, formatDate } = useI18n();
  if (item.readable === false) return <Badge variant="error">{t('secrets.unreadable')}</Badge>;
  const status: SecretStatus = item.status ?? 'ok';
  const date = statusDate(item);
  return <span title={date ? formatDate(date) : undefined}><Badge variant={STATUS_VARIANT[status]}>{t(`vault.status_${status}`)}</Badge></span>;
}

/** What each field of a secret is called in the panel and how the server is asked for it (`undefined`: the text or the whole document). */
function rowsOf(item: Detail, t: (key: 'vault.field_text' | 'vault.field_jsonStored') => string): { label: string; field?: string }[] {
  switch (item.type) {
    case undefined:
    case 'text': return [{ label: t('vault.field_text') }];
    case 'json': return [{ label: t('vault.field_jsonStored') }];
    case 'file': return [];
    case 'keyvalue': return (item.fields ?? []).map(field => ({ label: field, field }));
    default: {
      const known = TYPE_FIELDS[item.type];
      const have = item.fields ?? [...known];
      return [...known.filter(f => have.includes(f)), ...have.filter(f => !known.includes(f))].map(field => ({ label: field, field }));
    }
  }
}

function bytesOfBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** The panel's live region (what was revealed, hidden or copied) and its errors. */
function Notices({ announce, error, text }: { announce: ReturnType<typeof useReveal>['announce']; error: VaultError | null; text: (e: VaultError) => string }) {
  const { t } = useI18n();
  const message = announce
    ? t(announce.kind === 'revealed' ? 'vault.announceRevealed' : announce.kind === 'expired' ? 'vault.announceHidden' : announce.kind === 'copied' ? 'vault.announceCopied' : 'vault.announceCopyFailed', { name: announce.label })
    : '';
  return (
    <>
      <p role="status" aria-live="polite" className="min-h-4 text-xs text-muted">{message}</p>
      {error && (
        <div role="alert" className="rounded-lg border border-error/40 bg-error/10 px-3 py-2 text-xs text-error space-y-1">
          <p className="break-words">{text(error)}</p>
          {error.code === 'unreadable' && (
            <a href="#secrets-key" className="underline" onClick={event => { event.preventDefault(); document.getElementById('secrets-key')?.scrollIntoView?.({ block: 'start' }); }}>{t('vault.openKeyPanel')}</a>
          )}
        </div>
      )}
    </>
  );
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-2">
      <dt className="w-28 shrink-0 text-xs text-muted">{term}</dt>
      <dd className="min-w-0 flex-1 text-xs text-text break-words">{children}</dd>
    </div>
  );
}

/** The environment the panel looks at: `name` is the one asked for; `shown` only when the server has environments. */
export interface PanelEnv { name?: string; shown: boolean }

function ValueTab({ item, env, asked, mount }: { item: Detail; env: PanelEnv; asked?: string; mount?: SecretMount }) {
  const { t, formatDate, formatNumber } = useI18n();
  const { hasPermission } = useExtensions();
  const errorText = useVaultErrorText();
  const reveal = useReveal();
  const [error, setError] = useState<VaultError | null>(null);
  const canReveal = hasPermission('secrets:reveal') && item.readable !== false;
  const rows = rowsOf(item, t);

  const fetchValue = (field?: string) => async () => (await revealSecretField(consoleKitApi, item.name, field, env.name)).value;
  const guarded = (action: () => Promise<void>) => { setError(null); void action().catch(e => setError(vaultError(e))); };

  const download = () => guarded(async () => {
    const content = await fetchValue('content')();
    const blob = new Blob([bytesOfBase64(content)], { type: item.file?.contentType || 'application/octet-stream' });
    downloadBlob(blob, item.file?.fileName || item.name.split('/').pop() || 'secret');
  });

  return (
    <div className="space-y-4">
      <dl className="space-y-1.5">
        <Fact term={t('vault.factType')}>
          <span className="inline-flex items-center gap-1.5"><span className="text-primary"><SecretTypeIcon type={item.type ?? 'text'} size={14} /></span>{t(TYPE_KEYS[item.type ?? 'text'].title)}</span>
        </Fact>
        <Fact term={t('vault.factStatus')}>
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <StatusBadge item={item} />
            {item.stale && <Badge variant="warning">{t('vaultMounts.state_stale')}</Badge>}
            {item.missing && <Badge variant="error">{t('vaultMounts.badgeMissing')}</Badge>}
          </span>
        </Fact>
        {item.mount && <Fact term={t('vaultMounts.secretFrom')}>{mount ? `${mount.backendTitle ?? mount.backend} (${mount.path})` : item.mount}</Fact>}
        {item.description && <Fact term={t('secrets.description')}>{item.description}</Fact>}
        <Fact term={t('secrets.colOwner')}>{item.managed ? t('secrets.managed') : item.owner || t('secrets.shared')}</Fact>
        {item.expiresAt && <Fact term={t('vault.factExpires')}>{formatDate(item.expiresAt)}{' · '}{item.onExpiry === 'block' ? t('vault.blocked') : t('vault.warned')}</Fact>}
        {item.rotateEveryDays ? <Fact term={t('vault.factRotation')}>{t('vault.everyDays', { count: item.rotateEveryDays })}{item.rotationDueAt ? ` · ${t('vault.nextDue', { date: formatDate(item.rotationDueAt) })}` : ''}</Fact> : null}
        {env.shown && asked && <Fact term={t('vaultAdmin.valueFrom')}>{item.environment ? t('vaultAdmin.fromEnv', { env: item.environment }) : t('vaultAdmin.baseFallback')}</Fact>}
        {env.shown && !asked && item.environments && item.environments.length > 0 && <Fact term={t('vaultAdmin.ownValuesIn')}>{item.environments.join(', ')}</Fact>}
        {item.version !== undefined && <Fact term={t('vault.factVersion')}>{`v${formatNumber(item.version)}`}</Fact>}
        {item.readable === false && <Fact term={t('vault.factKey')}>{item.kid ? t('secrets.unreadableHint', { kid: item.kid }) : t('vault.errUnreadable')}</Fact>}
      </dl>

      {item.certificate && (
        <section aria-label={t('vault.certificateInfo')} className="space-y-1.5">
          <h3 className="text-xs font-medium text-heading">{t('vault.certificateInfo')}</h3>
          <dl className="space-y-1.5">
            <Fact term={t('vault.certSubject')}><span className="font-mono">{item.certificate.subject}</span></Fact>
            <Fact term={t('vault.certIssuer')}><span className="font-mono">{item.certificate.issuer}</span></Fact>
            <Fact term={t('vault.certValidFrom')}>{formatDate(item.certificate.notBefore)}</Fact>
            <Fact term={t('vault.certValidUntil')}>{formatDate(item.certificate.notAfter)}</Fact>
            <Fact term={t('vault.certFingerprint')}><span className="font-mono break-all">{item.certificate.fingerprint256}</span></Fact>
          </dl>
        </section>
      )}

      {item.type === 'file' && item.file && (
        <section aria-label={t('vault.fileInfo')} className="space-y-1.5">
          <h3 className="text-xs font-medium text-heading">{t('vault.fileInfo')}</h3>
          <dl className="space-y-1.5">
            <Fact term={t('vault.fileName')}><span>{item.file.fileName}</span></Fact>
            <Fact term={t('vault.fileType')}><span>{item.file.contentType}</span></Fact>
            <Fact term={t('vault.fileSize')}><span>{formatBytes(item.file.size, formatNumber)}</span></Fact>
          </dl>
          {canReveal && <button type="button" className={BUTTON} onClick={download}>{t('vault.download')}</button>}
        </section>
      )}

      {rows.length > 0 && (
        <section aria-label={t('vault.values')} className="space-y-2">
          <h3 className="text-xs font-medium text-heading">{t('vault.values')}</h3>
          {rows.map(({ label, field }) => (
            <FieldRow
              key={label}
              label={label}
              canReveal={canReveal}
              shown={reveal.shown[label]}
              onReveal={() => guarded(() => reveal.show(label, label, fetchValue(field)))}
              onCopy={() => guarded(() => reveal.copy(label, fetchValue(field), copyText))}
              onHide={() => reveal.hide(label)}
            />
          ))}
        </section>
      )}
      {item.mountReadOnly && <p role="note" className="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-muted">{t('vaultMounts.readOnlyNote', { backend: mount?.backendTitle ?? mount?.backend ?? item.mount ?? '' })}</p>}
      <Notices announce={reveal.announce} error={error} text={errorText} />
    </div>
  );
}

function VersionsTab({ item, env, onChanged, mount }: { item: Detail; env: PanelEnv; onChanged: () => void; mount?: SecretMount }) {
  const { t, formatDate, formatRelative } = useI18n();
  const { hasPermission } = useExtensions();
  const errorText = useVaultErrorText();
  const { confirm, dialog } = useConfirm();
  const reveal = useReveal();
  const paging = useSearchPaging({ prefix: 'v' });
  const [error, setError] = useState<VaultError | null>(null);
  const canReveal = hasPermission('secrets:reveal');
  const canWrite = hasPermission('secrets:write');
  const canAdmin = hasPermission('secrets:admin');
  const fetcher = useCallback(() => listSecretVersions(consoleKitApi, item.name, { page: paging.page + 1, size: paging.pageSize, env: env.name }), [item.name, paging.page, paging.pageSize, env.name]);
  // A mounted secret has the versions of its backend: none when the backend keeps none, and the server refuses (409 `mounted`) what it cannot do
  const keepsNone = item.mount !== undefined && mount?.capabilities.versions === false;
  const [refused, setRefused] = useState<VaultError | null>(null);
  const list = useAsync(useCallback(async () => {
    if (keepsNone) return { items: [], total: 0 };
    try {
      setRefused(null);
      return await fetcher();
    } catch (e) {
      const failure = vaultError(e);
      setRefused(failure.code === 'mounted' ? failure : null);
      throw e;
    }
  }, [keepsNone, fetcher]), [keepsNone, fetcher]);

  const guarded = (action: () => Promise<void>) => { setError(null); void action().catch(e => setError(vaultError(e))); };

  const restore = (v: SecretVersion) => confirm({
    title: t('vault.restoreTitle', { version: v.version }),
    message: t('vault.restoreMessage', { version: v.version }),
    confirmLabel: t('vault.restore'),
    cancelLabel: t('secrets.cancel'),
    onConfirm: async () => { await restoreSecretVersion(consoleKitApi, item.name, v.version, env.name); onChanged(); },
  });
  const remove = (v: SecretVersion) => confirm({
    title: t('vault.deleteVersionTitle', { version: v.version }),
    message: t('vault.deleteVersionMessage'),
    confirmLabel: t('secrets.delete'),
    cancelLabel: t('secrets.cancel'),
    tone: 'danger',
    onConfirm: async () => { await deleteSecretVersion(consoleKitApi, item.name, v.version, env.name); onChanged(); },
  });

  if (keepsNone) return <p className="text-xs text-muted">{t('vaultMounts.noVersions')}</p>;
  if (list.loading && !list.data) return <div className="flex justify-center py-6"><Spinner /></div>;
  if (!list.data && refused) return <p role="alert" className="text-xs text-muted">{errorText(refused)}</p>;
  if (!list.data) return <ErrorState title={t('vault.versionsFailed')} error={list.error} onRetry={list.refetch} />;
  const fieldsOf = (v: SecretVersion) => (v.fields.length ? v.fields : [undefined]);
  return (
    <div className="space-y-3">
      <ol aria-label={t('vault.versions')} className="space-y-2">
        {list.data.items.map(v => (
          <li key={v.version} aria-label={t('vault.versionN', { version: v.version })} className="rounded-lg border border-border px-3 py-2 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium text-heading">{`v${v.version}`}</span>
              {v.current && <Badge variant="info">{t('vault.current')}</Badge>}
              {!v.readable && <Badge variant="error">{t('secrets.unreadable')}</Badge>}
              {v.createdBy && <span className="text-text">{v.createdBy}</span>}
              <time dateTime={v.createdAt} title={formatDate(v.createdAt)} className="text-muted">{formatRelative(v.createdAt)}</time>
            </div>
            {v.comment && <p className="text-xs text-text break-words">{v.comment}</p>}
            {v.changedFields.length > 0 && (
              <p className="flex flex-wrap items-center gap-1 text-[11px] text-muted">
                <span>{t('vault.changed')}</span>
                {v.changedFields.map(field => <span key={field} className="font-mono rounded bg-control px-1.5 py-0.5 text-text">{field}</span>)}
              </p>
            )}
            {v.readable && canReveal && (
              <div className="space-y-1.5">
                {fieldsOf(v).map(field => {
                  const key = `${v.version}:${field ?? ''}`;
                  const name = field ?? t('vault.field_text').toLowerCase();
                  const shown = reveal.shown[key];
                  return (
                    <div key={key} className="flex flex-wrap items-center gap-2">
                      {shown ? (
                        <>
                          <code className="min-w-0 break-all font-mono text-xs text-heading bg-control border border-border rounded px-2 py-1 select-all whitespace-pre-wrap">{shown.value}</code>
                          <span role="timer" className="text-[11px] text-subtle">{t('vault.hiddenIn', { count: shown.left })}</span>
                          <button type="button" className={SMALL} aria-label={t('vault.hideNamed', { name })} onClick={() => reveal.hide(key)}>{t('vault.hide')}</button>
                        </>
                      ) : (
                        <button type="button" className={SMALL} aria-label={t('vault.revealOfVersion', { name, version: v.version })}
                          onClick={() => guarded(() => reveal.show(key, name, async () => (await revealSecretVersion(consoleKitApi, item.name, v.version, field, env.name)).value))}>
                          {field ? t('vault.revealField', { name: field }) : t('secrets.reveal')}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {!v.current && (
              <div className="flex flex-wrap gap-2">
                {v.readable && canWrite && <button type="button" className={SMALL} aria-label={t('vault.restoreVersion', { version: v.version })} onClick={() => void restore(v)}>{t('vault.restore')}</button>}
                {canAdmin && !item.mount && <button type="button" className={SMALL} aria-label={t('vault.deleteVersion', { version: v.version })} onClick={() => void remove(v)}>{t('secrets.delete')}</button>}
              </div>
            )}
          </li>
        ))}
      </ol>
      <Pagination page={paging.page} pageSize={paging.pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={API_PAGE_SIZES} />
      <Notices announce={reveal.announce} error={error} text={errorText} />
      {dialog}
    </div>
  );
}

/**
 * A secret in a side panel (its name in the URL): the Value tab (each field masked with Reveal and Copy per field, hidden again
 * after 30 seconds or when the panel closes; a certificate's subject and dates; a file's name, type and size with Download),
 * the Versions tab, and Rotate, Edit and Delete.
 */
export function SecretPanel({ name, folders, env, revision = 0, onOpenFolderRules, onClose, onChanged }: {
  name: string; folders: readonly SecretFolder[]; env: PanelEnv;
  /** Moves on every change the page knows of (a write here, an import, a restore, a folder change, a mount refresh): what the panel shows is read again and what was revealed is hidden. */
  revision?: number;
  /** Opens the rules of a folder (offered when the person may edit them and the server has them). */
  onOpenFolderRules?: (path: string) => void;
  /** `replace`: the secret is gone (deleted), so Back must not reopen it. */
  onClose: (replace?: boolean) => void; onChanged: () => void;
}) {
  const { t } = useI18n();
  const { hasPermission } = useExtensions();
  const { confirm, dialog } = useConfirm();
  const [params, setParams] = useSearchParams();
  const prefix = useId();
  // `resolved`: an environment without a value of its own answers the base value, marked `fallback`
  const fetcher = useCallback(async (): Promise<Detail | 'unavailable'> => {
    try {
      return await getSecret(consoleKitApi, name, env.name, true) as Detail;
    } catch (e) {
      // A secret that is gone, or that the person may not read, is not a failure to retry
      const status = vaultError(e).status;
      if (status === 404 || status === 403) return 'unavailable';
      throw e;
    }
  }, [name, env.name, revision]);
  // The Access tab exists only on a server that answers the rules; a 404 leaves it out
  const accessFetcher = useCallback(() => getSecretAccess(consoleKitApi, name), [name, revision]);
  const access = useAsync(accessFetcher, [accessFetcher]);
  const detail = useAsync(fetcher, [fetcher]);
  const [dialogFor, setDialogFor] = useState<{ name: string; kind: 'edit' | 'rotate' } | null>(null);
  // A dialog belongs to the secret it was opened for: another secret starts without one
  const dialogs = dialogFor?.name === name ? dialogFor.kind : null;
  const setDialogs = (kind: 'edit' | 'rotate' | null) => setDialogFor(kind ? { name, kind } : null);
  const unavailable = detail.data === 'unavailable';
  const item = detail.data === 'unavailable' ? null : detail.data;
  // The mount a secret comes from (its backend and what that can do); without it the panel still works
  const mountId = item?.mount;
  const mountFetcher = useCallback(async (): Promise<SecretMount | null> => (mountId ? await getSecretMount(consoleKitApi, mountId).catch(() => null) : null), [mountId]);
  const mountInfo = useAsync(mountFetcher, [mountFetcher]).data ?? undefined;
  const canWrite = hasPermission('secrets:write');
  const canAdmin = hasPermission('secrets:admin');
  // The page bumps `revision`, which reads the secret and the tabs again and hides what was revealed
  const changed = () => onChanged();
  // What the person does to the secret goes to the value on screen: its own environment's, else the base
  const ops: PanelEnv = { name: item?.environment, shown: env.shown };

  const hasAccess = access.data !== null;
  const wanted = params.get('tab');
  const tab: 'value' | 'versions' | 'access' | 'activity' | 'usedby' = wanted === 'versions' || wanted === 'activity' || wanted === 'usedby' ? wanted : wanted === 'access' && (hasAccess || access.loading) ? 'access' : 'value';
  const setTab = (id: string) => setParams(prev => {
    const next = new URLSearchParams(prev);
    if (id === 'value') next.delete('tab'); else next.set('tab', id);
    for (const key of ['vpage', 'vsize', 'apage', 'asize', 'akind']) next.delete(key);
    return next;
  });

  const remove = async () => {
    if (!item) return;
    const uses = item.usedBy ?? [];
    const used = uses.length > 0;
    await confirm({
      title: t('secrets.deleteTitle', { name: item.name }),
      message: used ? (
        <div className="space-y-2">
          <p>{t('secrets.deleteUsedMessage', { name: item.name })}</p>
          <ul className="list-disc pl-5 space-y-0.5 text-xs">
            {uses.map((use, index) => <li key={index}>{use.kind === 'connection' ? t('secrets.usageConnection', { name: use.connection ?? '' }) : t('secrets.usageSetting', { path: usagePath(use) })}</li>)}
          </ul>
        </div>
      ) : t('secrets.deleteMessage'),
      confirmLabel: used ? t('secrets.deleteAnyway') : t('secrets.deleteConfirm'),
      cancelLabel: t('secrets.cancel'),
      tone: 'danger',
      onConfirm: async () => { await deleteSecret(consoleKitApi, item.name, used, item.environment); onChanged(); onClose(true); },
    });
  };

  const tabs = useMemo(() => [
    { id: 'value', label: t('vault.tabValue') },
    { id: 'versions', label: t('vault.tabVersions') },
    ...(hasAccess ? [{ id: 'access', label: t('vaultAdmin.tabAccess') }] : []),
    { id: 'activity', label: t('vaultAdmin.tabActivity') },
    { id: 'usedby', label: t('vault.usedBy') },
  ], [t, hasAccess]);
  const writable = canWrite && item && !item.managed && !item.mountReadOnly;
  const actions = item ? (
    <>
      {writable && item.readable !== false && <button type="button" className={BUTTON} onClick={() => setDialogs('rotate')}>{t('vault.rotate')}</button>}
      {writable && item.readable !== false && <button type="button" className={BUTTON} onClick={() => setDialogs('edit')}>{t('vault.edit')}</button>}
      {writable && <button type="button" className={DANGER} onClick={() => void remove()}>{t('secrets.delete')}</button>}
    </>
  ) : undefined;

  return (
    <SidePanel open title={name} width="lg" onClose={() => onClose()} actions={actions}>
      {detail.loading && !item ? <div className="flex justify-center py-8"><Spinner /></div>
        : unavailable ? <p role="note" className="text-xs text-muted">{t('vault.panelUnavailable')}</p>
        : !item ? <ErrorState title={t('vault.panelFailed')} error={detail.error} onRetry={detail.refetch} />
        : (
          <div className="space-y-4">
            <Tabs tabs={tabs} active={tab} onChange={setTab} label={t('vault.panelTabs')} idPrefix={prefix} />
            <div role="tabpanel" aria-labelledby={tabId(prefix, tab)} key={`${name}:${tab}:${env.name ?? ''}:${item.environment ?? ''}:${item.version ?? ''}:${revision}`}>
              {tab === 'value' && <ValueTab item={item} env={ops} asked={env.name} mount={mountInfo} />}
              {tab === 'versions' && <VersionsTab item={item} env={ops} onChanged={changed} mount={mountInfo} />}
              {tab === 'access' && (access.data
                ? (
                  <div className="space-y-3">
                    {item.mount && <p role="note" className="text-xs text-muted">{t('vaultMounts.rulesNote')}</p>}
                    <AccessTab key={JSON.stringify(access.data)} name={name} access={access.data} canEdit={canWrite && canAdmin && !item.managed && !item.mount} onChanged={changed} onOpenFolderRules={onOpenFolderRules} />
                  </div>
                )
                : <div className="flex justify-center py-6"><Spinner /></div>)}
              {tab === 'activity' && <ActivityTab name={name} env={item.environment} />}
              {tab === 'usedby' && <UsedByTab uses={item.usedBy ?? []} />}
            </div>
          </div>
        )}
      {dialogs === 'edit' && item && <SecretWizard existing={item} folders={folders} environment={env.shown ? env.name : undefined} onSaved={() => changed()} onClose={() => setDialogs(null)} onReload={() => changed()} />}
      {dialogs === 'rotate' && item && <RotateDialog secret={item} env={item.environment} onRotated={() => changed()} onClose={() => setDialogs(null)} />}
      {dialog}
    </SidePanel>
  );
}
