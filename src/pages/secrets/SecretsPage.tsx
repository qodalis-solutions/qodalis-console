import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import {
  EmptyState, ErrorState, FormDialog, FormField, INPUT_CLASS, Modal, Pagination, SearchBox, SkeletonTable, copyText, deleteSecret, getSecret,
  getSecretsStatus, listSecrets, maxLength, migrateSecrets, minLength, pattern, putSecret, rekeySecrets, required, revealSecret, useForm,
} from '@qodalis/console-kit';
import type { FormRules, Rule, SecretSummary, SecretUsage, SecretsStatus } from '@qodalis/console-kit';
import { consoleKitApi } from '../../api/kitApi';
import { serverMessage } from '../../api/auth';
import Badge from '../../components/Badge';
import DataTable from '../../components/DataTable';
import DropdownMenu, { type DropdownMenuItem } from '../../components/DropdownMenu';
import HeaderOrToolbar from '../../components/HeaderOrToolbar';
import { useConfirm } from '../../components/useConfirm';
import { useExtensions } from '../../context/ExtensionsContext';
import { useApi } from '../../hooks/useApi';
import { useClampSearchPage, useSearchPaging } from '../../hooks/useSearchPaging';
import { useI18n } from '../../i18n';

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
const RESERVED_PREFIX = /^(config|connection):/i;
/** How long a revealed value stays on screen. */
const REVEAL_SECONDS = 30;
const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const PRIMARY = 'px-3 py-1.5 text-xs rounded-lg bg-primary text-on-primary hover:bg-primary-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const MENU_BUTTON = 'px-2 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

type Notice = { kind: 'status' | 'alert'; text: ReactNode };
type Editing = { mode: 'new' } | { mode: 'replace' | 'description'; secret: SecretSummary };

const usedTotal = (row: SecretSummary) => (row.usedBy ? row.usedBy.settings + row.usedBy.connections : 0);
const usagePath = (use: SecretUsage) => [use.provider, use.section, use.key].filter(Boolean).join(' / ');

/** The dialogs that write a secret: New (name, value, description), Replace value (the value alone) and Edit description. */
function SecretFormDialog({ editing, onSaved, onClose }: { editing: Editing; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const mode = editing.mode;
  const secret = 'secret' in editing ? editing.secret : undefined;
  type Values = { name: string; value: string; description: string };
  // A value is never pre-filled: only the description of an existing secret is
  const initial = useMemo<Values>(() => ({ name: secret?.name ?? '', value: '', description: mode === 'description' ? (secret?.description ?? '') : '' }), [secret, mode]);
  const rules: FormRules<Values> = {};
  if (mode === 'new') {
    rules.name = [
      required(),
      pattern(NAME_PATTERN, t('secrets.nameInvalid')),
      ((v: string) => (RESERVED_PREFIX.test(v.trim()) ? t('secrets.nameReserved') : null)) as Rule<string, Values>,
    ];
  }
  if (mode !== 'description') rules.value = [required(), maxLength(65536)];
  const form = useForm<Values>({ initial, rules });
  const labels = { name: t('secrets.name'), value: mode === 'replace' ? t('secrets.newValue') : t('secrets.value'), description: t('secrets.description') };

  const save = async (v: Values) => {
    const description = v.description.trim();
    if (mode === 'new') await putSecret(consoleKitApi, v.name.trim(), { value: v.value, ...(description ? { description } : {}) });
    else if (mode === 'replace') await putSecret(consoleKitApi, secret!.name, { value: v.value });
    else await putSecret(consoleKitApi, secret!.name, { description });
    onSaved();
    onClose();
  };

  const title = mode === 'new' ? t('secrets.newTitle') : mode === 'replace' ? t('secrets.replaceTitle', { name: secret!.name }) : t('secrets.editTitle', { name: secret!.name });
  const submit = mode === 'new' ? t('secrets.create') : mode === 'replace' ? t('secrets.replace') : t('secrets.save');
  return (
    <FormDialog title={title} onClose={onClose} form={form} onSubmit={save} labels={labels} submitLabel={submit} cancelLabel={t('secrets.cancel')}>
      {mode === 'new' && (
        <FormField form={form} name="name" label={labels.name} hint={t('secrets.nameHint')} required>
          {props => <input {...props} type="text" autoComplete="off" spellCheck={false} autoFocus className={INPUT_CLASS} />}
        </FormField>
      )}
      {mode !== 'description' && (
        <FormField form={form} name="value" label={labels.value} hint={mode === 'new' ? t('secrets.valueHint') : undefined} required>
          {props => <input {...props} type="password" autoComplete="new-password" autoFocus={mode === 'replace'} className={INPUT_CLASS} />}
        </FormField>
      )}
      {mode !== 'replace' && (
        <FormField form={form} name="description" label={labels.description}>
          {props => <input {...props} type="text" autoComplete="off" autoFocus={mode === 'description'} className={INPUT_CLASS} />}
        </FormField>
      )}
    </FormDialog>
  );
}

/**
 * Reveal: asks for the reason (3 to 200 characters, kept in the audit log), shows the value for 30 seconds with a Copy
 * button, then hides it. The value lives only in this component's state: it is dropped when the time is up and when the
 * dialog closes.
 */
function RevealDialog({ secret, onClose }: { secret: SecretSummary; onClose: () => void }) {
  const { t } = useI18n();
  const [value, setValue] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [copied, setCopied] = useState(false);
  const initial = useMemo(() => ({ reason: '' }), []);
  const form = useForm({ initial, rules: { reason: [required(), minLength(3), maxLength(200)] } });

  useEffect(() => {
    if (value === null) return;
    const timer = setTimeout(() => { setValue(null); setHidden(true); setCopied(false); }, REVEAL_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [value]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  const title = t('secrets.revealTitle', { name: secret.name });
  if (value === null && !hidden) {
    return (
      <FormDialog
        title={title}
        onClose={onClose}
        form={form}
        onSubmit={async ({ reason }) => { setValue((await revealSecret(consoleKitApi, secret.name, reason.trim())).value); }}
        labels={{ reason: t('secrets.reason') }}
        submitLabel={t('secrets.reveal')}
        cancelLabel={t('secrets.cancel')}
      >
        <p className="text-xs text-muted">{t('secrets.revealIntro')}</p>
        <FormField form={form} name="reason" label={t('secrets.reason')} hint={t('secrets.reasonHint')} required>
          {props => <textarea {...props} rows={2} autoFocus className={INPUT_CLASS} />}
        </FormField>
      </FormDialog>
    );
  }
  return (
    <Modal open onClose={onClose} title={title} actions={<button type="button" className={BUTTON} onClick={onClose}>{t('secrets.done')}</button>}>
      {value !== null ? (
        <div className="space-y-3">
          <div className="flex items-start gap-2">
            <code className="flex-1 min-w-0 break-all font-mono text-xs text-heading bg-control border border-border rounded px-2 py-1.5 select-all">{value}</code>
            <button type="button" className={BUTTON} onClick={() => void copyText(value).then(ok => setCopied(ok))}>{copied ? t('secrets.copied') : t('secrets.copy')}</button>
          </div>
          <p className="text-xs text-subtle">{t('secrets.valueShown')}</p>
        </div>
      ) : (
        <p className="text-xs text-muted">{t('secrets.valueHidden')}</p>
      )}
    </Modal>
  );
}

function Band({ tone, children }: { tone: 'info' | 'warning' | 'error'; children: ReactNode }) {
  const style = { info: 'border-info/30 bg-info/[0.06] text-info', warning: 'border-warning/40 bg-warning/10 text-warning', error: 'border-error/40 bg-error/10 text-error' }[tone];
  return <div role={tone === 'error' ? 'alert' : 'status'} data-tone={tone} className={`rounded-lg border px-3 py-2 text-xs space-y-2 ${style}`}>{children}</div>;
}

/**
 * Where the master key comes from (a warning for a generated one, an error when the server cannot write), the secrets
 * that cannot be read, the settings that still hold their secret as plain text (Move into the vault) and the secrets under a
 * previous key (Re-wrap): the last two for `secrets:admin`.
 */
function StatusBand({ status, unreadableKids, canAdmin, onChanged }: { status: SecretsStatus; unreadableKids: string[]; canAdmin: boolean; onChanged: () => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<'move' | 'rekey' | null>(null);
  const [result, setResult] = useState<Notice | null>(null);

  const run = async (kind: 'move' | 'rekey') => {
    setBusy(kind);
    setResult(null);
    try {
      if (kind === 'move') {
        const { moved, failed } = await migrateSecrets(consoleKitApi);
        setResult({ kind: failed > 0 ? 'alert' : 'status', text: [t('secrets.moved', { count: moved }), failed > 0 ? t('secrets.moveFailed', { count: failed }) : ''].filter(Boolean).join(' ') });
      } else {
        const { rewrapped, unreadable } = await rekeySecrets(consoleKitApi);
        setResult({ kind: unreadable > 0 ? 'alert' : 'status', text: [t('secrets.rewrapped', { count: rewrapped }), unreadable > 0 ? t('secrets.rewrapUnreadable', { count: unreadable }) : ''].filter(Boolean).join(' ') });
      }
    } catch (err) {
      setResult({ kind: 'alert', text: t('secrets.actionFailed', { message: serverMessage(err) }) });
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  const plainList = Array.isArray(status.plainTextSettings) ? status.plainTextSettings : [];
  const plainCount = Array.isArray(status.plainTextSettings) ? status.plainTextSettings.length : (status.plainTextSettings ?? 0);
  const rekey = typeof status.needsRekey === 'number' ? status.needsRekey : status.needsRekey ? 1 : 0;
  const key = status.keySource === 'none'
    ? (status.writable ? <Band tone="info"><p>{t('secrets.keyNone')}</p></Band> : <Band tone="error"><p>{t('secrets.keyMissing')}</p></Band>)
    : status.keySource === 'generated' ? <Band tone="warning"><p>{t('secrets.keyGenerated')}</p></Band>
    : <p className="text-xs text-subtle">{t(status.keySource === 'env' ? 'secrets.keyEnv' : status.keySource === 'file' ? 'secrets.keyFile' : 'secrets.keyCode')}{status.kid ? ` (${status.kid})` : ''}</p>;

  return (
    <div className="space-y-2">
      {key}
      {status.unreadable > 0 && (
        <Band tone="error">
          <p>{t('secrets.unreadableBand', { count: status.unreadable })}</p>
          {unreadableKids.length > 0 && <p>{t('secrets.unreadableKeys', { kids: unreadableKids.join(', ') })}</p>}
        </Band>
      )}
      {plainCount > 0 && (
        <Band tone="warning">
          <p>{t('secrets.plainText', { count: plainCount })}</p>
          {plainList.length > 0 && <ul className="list-disc pl-5">{plainList.map(s => <li key={`${s.provider}/${s.section}/${s.key}`} className="font-mono">{`${s.provider} / ${s.section} / ${s.key}`}</li>)}</ul>}
          {canAdmin && <button type="button" className={BUTTON} disabled={busy !== null} onClick={() => void run('move')}>{t('secrets.moveToVault')}</button>}
        </Band>
      )}
      {rekey > 0 && (
        <Band tone="warning">
          <p>{typeof status.needsRekey === 'number' ? t('secrets.rekey', { count: rekey }) : t('secrets.rekeyUnknown')}</p>
          {canAdmin && <button type="button" className={BUTTON} disabled={busy !== null} onClick={() => void run('rekey')}>{t('secrets.rewrap')}</button>}
        </Band>
      )}
      {result && <Band tone={result.kind === 'alert' ? 'error' : 'info'}><p>{result.text}</p></Band>}
    </div>
  );
}

/**
 * Secrets: the vault's entries, paged with the pager, the search and "show managed" in the URL (spec 4.2). Values are never
 * listed: Reveal (`secrets:reveal`) asks for a reason and shows one for 30 seconds; New and Replace never pre-fill. A
 * managed secret (made for a setting or a connection field) can only be revealed: its owner record changes or removes it.
 */
export default function SecretsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { t, formatRelative, formatDate } = useI18n();
  const { hasPermission } = useExtensions();
  const canWrite = hasPermission('secrets:write');
  const canReveal = hasPermission('secrets:reveal');
  const canAdmin = hasPermission('secrets:admin');
  const { confirm, dialog } = useConfirm();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const managed = params.get('managed') === '1';
  const paging = useSearchPaging();
  const { page, pageSize } = paging;
  const [editing, setEditing] = useState<Editing | null>(null);
  const [revealing, setRevealing] = useState<SecretSummary | null>(null);

  const fetcher = useCallback(() => listSecrets(consoleKitApi, { page: page + 1, size: pageSize, q: q || undefined, managed: managed ? undefined : false }), [page, pageSize, q, managed]);
  const list = useApi(fetcher, [fetcher]);
  const status = useApi(() => getSecretsStatus(consoleKitApi), []);
  useClampSearchPage(paging, list.data?.total);
  const items = list.data?.items ?? [];
  const unreadableKids = [...new Set(items.filter(item => item.readable === false && item.kid).map(item => item.kid!))];
  const changed = () => { void list.refresh(); void status.refresh(); };

  const setParam = (name: string, value: string | null) => setParams(prev => {
    const next = new URLSearchParams(prev);
    if (value) next.set(name, value);
    else next.delete(name);
    next.delete('page');
    return next;
  }, { replace: true });

  const remove = async (row: SecretSummary) => {
    let uses: SecretUsage[] = [];
    try {
      const detail = await getSecret(consoleKitApi, row.name);
      if (Array.isArray(detail.usedBy)) uses = detail.usedBy;
    } catch {
      // The plain delete decides: the server refuses a used secret (409 in_use)
    }
    const used = uses.length > 0;
    await confirm({
      title: t('secrets.deleteTitle', { name: row.name }),
      message: used
        ? (
          <div className="space-y-2">
            <p>{t('secrets.deleteUsedMessage', { name: row.name })}</p>
            <ul className="list-disc pl-5 space-y-0.5 text-xs">
              {uses.map((use, index) => <li key={index}>{use.kind === 'connection' ? t('secrets.usageConnection', { name: use.connection ?? '' }) : t('secrets.usageSetting', { path: usagePath(use) })}</li>)}
            </ul>
          </div>
        )
        : t('secrets.deleteMessage'),
      confirmLabel: used ? t('secrets.deleteAnyway') : t('secrets.deleteConfirm'),
      cancelLabel: t('secrets.cancel'),
      tone: 'danger',
      onConfirm: async () => {
        await deleteSecret(consoleKitApi, row.name, used);
        changed();
      },
    });
  };

  const menu = (row: SecretSummary): DropdownMenuItem[] => [
    { key: 'replace', label: t('secrets.replaceValue'), onSelect: () => setEditing({ mode: 'replace', secret: row }) },
    ...(row.readable === false ? [] : [{ key: 'description', label: t('secrets.editDescription'), onSelect: () => setEditing({ mode: 'description', secret: row }) }]),
    { key: 'delete', label: t('secrets.delete'), tone: 'danger', onSelect: () => void remove(row) },
  ];

  const writable = status.data ? status.data.writable : true;
  return (
    <div>
      <HeaderOrToolbar
        embedded={embedded}
        title={t('secrets.title')}
        subtitle={t('secrets.subtitle')}
        actions={canWrite ? <button type="button" className={PRIMARY} disabled={!writable} onClick={() => setEditing({ mode: 'new' })}>{t('secrets.newSecret')}</button> : undefined}
      />
      <div className={embedded ? 'space-y-4' : 'p-4 sm:p-6 space-y-4'}>
        {status.data && <StatusBand status={status.data} unreadableKids={unreadableKids} canAdmin={canAdmin} onChanged={changed} />}
        <div className="flex flex-wrap items-center gap-3">
          <SearchBox value={q} onApply={v => setParam('q', v)} label={t('secrets.search')} />
          <label className="inline-flex items-center gap-2 text-xs text-text">
            <input type="checkbox" checked={managed} onChange={e => setParam('managed', e.target.checked ? '1' : null)} className="accent-primary" />
            {t('secrets.showManaged')}
          </label>
        </div>
        {list.loading && !list.data ? (
          <SkeletonTable rows={5} columns={5} />
        ) : !list.data ? (
          <ErrorState title={t('secrets.loadFailed')} error={list.error} onRetry={list.refetch} />
        ) : (
          <>
            <DataTable
              data={items}
              keyExtractor={row => row.name}
              emptyMessage={<EmptyState message={q ? t('secrets.noMatch', { q }) : t('secrets.noSecrets')} />}
              columns={[
                {
                  key: 'name', header: t('secrets.colName'),
                  render: (row: SecretSummary) => (
                    <div className="min-w-0">
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-heading break-all">{row.name}</span>
                        {row.readable === false && <span title={row.kid ? t('secrets.unreadableHint', { kid: row.kid }) : undefined}><Badge variant="error">{t('secrets.unreadable')}</Badge></span>}
                      </span>
                      {row.description && <p className="text-[11px] text-subtle break-words">{row.description}</p>}
                    </div>
                  ),
                },
                {
                  key: 'owner', header: t('secrets.colOwner'), className: 'hidden sm:table-cell',
                  render: (row: SecretSummary) => (row.managed ? <Badge variant="neutral">{t('secrets.managed')}</Badge> : <span className="text-xs text-text">{row.owner || t('secrets.shared')}</span>),
                },
                {
                  key: 'usedBy', header: t('secrets.colUsedBy'), className: 'hidden md:table-cell',
                  render: (row: SecretSummary) => (usedTotal(row) > 0 ? <span className="text-xs text-text">{usedTotal(row)}</span> : <span className="text-xs text-subtle">{t('secrets.notUsed')}</span>),
                },
                {
                  key: 'changed', header: t('secrets.colChanged'), className: 'hidden lg:table-cell',
                  render: (row: SecretSummary) => (row.updatedAt ? <time dateTime={row.updatedAt} title={formatDate(row.updatedAt)} className="text-xs text-muted">{formatRelative(row.updatedAt)}</time> : null),
                },
                {
                  key: 'actions', header: t('secrets.colActions'), className: 'w-px whitespace-nowrap',
                  render: (row: SecretSummary) => (
                    <span className="inline-flex items-center gap-2">
                      {canReveal && row.readable !== false && (
                        <button type="button" className={BUTTON} aria-label={t('secrets.revealFor', { name: row.name })} onClick={() => setRevealing(row)}>{t('secrets.reveal')}</button>
                      )}
                      {canWrite && !row.managed && (
                        <DropdownMenu items={menu(row)} label={t('secrets.actionsFor', { name: row.name })} align="end" buttonClassName={MENU_BUTTON}>⋯</DropdownMenu>
                      )}
                    </span>
                  ),
                },
              ]}
            />
            <Pagination page={page} pageSize={pageSize} total={list.data.total} onPage={paging.setPage} onPageSize={paging.setPageSize} sizes={paging.sizes} />
          </>
        )}
      </div>
      {editing && <SecretFormDialog editing={editing} onSaved={changed} onClose={() => setEditing(null)} />}
      {revealing && <RevealDialog secret={revealing} onClose={() => setRevealing(null)} />}
      {dialog}
    </div>
  );
}
