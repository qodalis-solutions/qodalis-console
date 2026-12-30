import { useCallback, useId, useMemo, useState, type ReactNode } from 'react';
import { ErrorState, Modal, MultiSelect, Spinner, StepList, SubmitButton, errorText, useForm } from '@qodalis/console-kit';
import { getPluginSetup, savePluginSetup, serverErrorCode, setupMissingKeys, skipPluginSetup } from '../../../api/serverMarketplace';
import { ConfigValidationError } from '../../../api/config';
import { useRestart } from '../../../context/RestartContext';
import { useApi } from '../../../hooks/useApi';
import { useI18n, type MessageKey } from '../../../i18n';
import type { ConfigEntry, PluginSetupView } from '../../../types';
import ConfigInput from '../../config/ConfigInput';
import { groupRuns, layoutEntries } from '../../config/configLayout';
import { displayValue, type Edit } from '../../config/configValue';
import FailureNotice from '../FailureNotice';
import RestartNotice from '../RestartNotice';
import { definedEdits, missingOnPage, pageChanges, setupPages, type SetupPage } from './setupSteps';

const STEP_LABEL: Record<SetupPage['id'] | 'finish', MessageKey> = {
  connections: 'plugins.setupStepConnections',
  secrets: 'plugins.setupStepSecrets',
  settings: 'plugins.setupStepSettings',
  permissions: 'plugins.setupStepPermissions',
  overview: 'plugins.setupStepOverview',
  finish: 'plugins.setupStepFinish',
};
const STEP_HINT: Partial<Record<SetupPage['id'], MessageKey>> = {
  connections: 'plugins.setupConnectionsHint',
  secrets: 'plugins.setupSecretsHint',
  settings: 'plugins.setupSettingsHint',
  permissions: 'plugins.setupPermissionsHint',
};

const SECONDARY_BUTTON = 'px-3 py-1.5 text-sm rounded-lg bg-control hover:bg-control-hover text-text disabled:opacity-50 disabled:cursor-not-allowed';
const PRIMARY_BUTTON = 'px-3 py-1.5 text-sm rounded-lg bg-primary text-on-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5';

export interface PluginSetupWizardProps {
  /** The plugin's marketplace name. */
  name: string;
  /** Its title, until the server's view says it. */
  title?: string;
  /** The wizard closed (finished, skipped or left); the lists are read again by the caller. */
  onClose: () => void;
}

/**
 * The setup wizard of a server plugin installed from the Plugin store: connections, secrets, settings and permissions in
 * the order the server's plan gives, then a finish page. Each step is saved with Next; Skip setup, the close button and
 * Escape mark the setup skipped while it is still pending, and the plugin stays installed as it was.
 */
export default function PluginSetupWizard({ name, title, onClose }: PluginSetupWizardProps) {
  const { t } = useI18n();
  const fetcher = useCallback(() => getPluginSetup(name), [name]);
  const { data, loading, error, refetch } = useApi(fetcher, [fetcher]);
  const shownTitle = data?.title || title || name;
  if (data) return <WizardBody key={name} initial={data} onClose={onClose} />;
  return (
    <Modal open onClose={onClose} size="sm" title={t('plugins.setupTitle', { title: shownTitle })}
      actions={<button type="button" onClick={onClose} className={SECONDARY_BUTTON}>{t('plugins.setupClose')}</button>}>
      {loading && <Spinner label={t('plugins.setupLoading')} />}
      {error && <ErrorState compact title={t('plugins.setupLoadFailed')} error={error} onRetry={refetch} />}
    </Modal>
  );
}

function WizardBody({ initial, onClose }: { initial: PluginSetupView; onClose: () => void }) {
  const { t } = useI18n();
  const hintId = useId();
  const { canRestart, requestRestart } = useRestart();
  const [view, setView] = useState(initial);
  const [pageId, setPageId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ title: string; message: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [restartDismissed, setRestartDismissed] = useState(false);
  const [finished, setFinished] = useState(false);
  const [granted, setGranted] = useState<Record<string, string[]>>({});
  const [grants, setGrants] = useState<Record<string, string[]>>(() => {
    const known = new Set((initial.groups ?? []).map(g => g.name));
    return Object.fromEntries((initial.permissions ?? []).map(p => [p.name, p.suggested.filter(g => known.has(g))]));
  });
  const title = view.title;

  // One form value per setting (its edit, undefined while untouched); the Config page's validators decide the errors
  const [formInitial] = useState(() => Object.fromEntries(initial.entries.map(e => [e.key, undefined])) as Record<string, Edit | undefined>);
  const edits = (values: Record<string, Edit | undefined>) => definedEdits(values);
  const pagesFor = (values: Record<string, Edit | undefined>) => setupPages(view, edits(values));
  const form = useForm<Record<string, Edit | undefined>>({
    initial: formInitial,
    validate: values => {
      const current = edits(values);
      const pages = setupPages(view, current);
      const page = pages.find(p => p.id === pageId) ?? pages[0];
      const out: Record<string, { key: MessageKey } | string> = {};
      for (const [key, problem] of Object.entries(pageChanges(view, page, current).problems)) out[key] = t(problem.key, problem.params);
      for (const key of missingOnPage(page, current)) out[key] ??= { key: 'formRequired' } as never;
      return out as never;
    },
  });
  const current = edits(form.values);
  const pages = pagesFor(form.values);
  const onFinish = pageId === 'finish' || finished;
  const page = onFinish ? null : pages.find(p => p.id === pageId) ?? pages[0];
  const pageIndex = page ? pages.indexOf(page) : pages.length;
  const isLast = page !== null && pageIndex === pages.length - 1;
  const labels = useMemo(() => Object.fromEntries(view.entries.map(e => [e.key, e.label || e.key])), [view.entries]);
  const unfinished = view.state === 'pending' && !onFinish;

  async function close() {
    if (busy) return;
    if (view.state === 'pending' && !finished) await skipPluginSetup(view.name).catch(() => undefined);
    onClose();
  }

  function setEdit(key: string, edit: Edit | undefined) {
    form.setValue(key, edit);
    setServerErrors(prev => {
      if (!(key in prev)) return prev;
      const { [key]: _gone, ...rest } = prev;
      void _gone;
      return rest;
    });
  }

  async function save(finish: boolean) {
    if (!page) return;
    setFailure(null);
    setNotice(null);
    const { changes } = pageChanges(view, page, current);
    const pageGrants = page.id === 'permissions'
      ? Object.fromEntries(Object.entries(grants).filter(([, groups]) => groups.length > 0))
      : {};
    const body = {
      ...(Object.keys(changes).length > 0 ? { values: changes } : {}),
      ...(Object.keys(pageGrants).length > 0 ? { grants: pageGrants } : {}),
      ...(finish ? { finish: true } : {}),
    };
    setBusy(true);
    try {
      if (Object.keys(body).length > 0) {
        await savePluginSetup(view.name, body);
        if (Object.keys(pageGrants).length > 0) setGranted(prev => ({ ...prev, ...pageGrants }));
        // What was saved now comes from the server, not from the edits
        for (const key of Object.keys(changes)) form.setValue(key, undefined);
        const fresh = await getPluginSetup(view.name).catch(() => null);
        setView(prev => ({ ...(fresh ?? prev), state: finish ? 'done' : (fresh ?? prev).state }));
      }
      if (finish) {
        setFinished(true);
        setPageId('finish');
      } else {
        setPageId(pages[pageIndex + 1]?.id ?? 'finish');
      }
      setAdvancedOpen(false);
    } catch (err) {
      if (err instanceof ConfigValidationError) {
        setServerErrors(err.errors);
      } else if (serverErrorCode(err) === 'vault-read-only') {
        setNotice(t('plugins.setupVaultReadOnly'));
      } else if (finish && setupMissingKeys(err).length > 0) {
        setFailure({ title: t('plugins.setupSaveFailed'), message: t('plugins.setupFinishMissing', { keys: setupMissingKeys(err).map(k => labels[k] ?? k).join(', ') }) });
      } else {
        setFailure({ title: t('plugins.setupSaveFailed'), message: errorText(err) });
      }
    } finally {
      setBusy(false);
    }
  }

  const stepList = (
    <StepList
      steps={[...pages.map(p => ({ id: p.id as string, label: t(STEP_LABEL[p.id]) })), { id: 'finish', label: t(STEP_LABEL.finish) }]}
      current={onFinish ? 'finish' : (page?.id ?? 'finish')}
    />
  );

  // An early plugin has to load once before it can be set up: no fields, only the restart
  if (!view.preload && !onFinish) {
    return (
      <Modal open onClose={() => void close()} closeOnBackdrop={false} size="md" title={t('plugins.setupTitle', { title })}
        actions={
          <>
            {unfinished && <button type="button" onClick={() => void close()} disabled={busy} className={`${SECONDARY_BUTTON} mr-auto`}>{t('plugins.setupSkip')}</button>}
            <button type="button" onClick={() => void close()} disabled={busy} className={SECONDARY_BUTTON}>{t('plugins.setupClose')}</button>
            {canRestart && <button type="button" onClick={requestRestart} className={PRIMARY_BUTTON}>{t('restart.restartServer')}</button>}
          </>
        }>
        <div data-testid="setup-preload" className="space-y-2 text-sm">
          <Intro view={view} />
          <p className="font-medium text-heading">{t('plugins.setupPreloadTitle')}</p>
          <p className="text-muted">{t('plugins.setupPreloadBody', { title })}</p>
        </div>
      </Modal>
    );
  }

  const advancedList = page ? layoutEntries(page.entries).advanced : [];
  const advancedForced = advancedList.some(e => form.errors[e.key] !== undefined && typeof form.errors[e.key] === 'string' || serverErrors[e.key] !== undefined);
  const showAdvanced = advancedList.length > 0 && (advancedOpen || advancedForced);
  const shown = page ? (() => { const { main, advanced } = layoutEntries(page.entries); return showAdvanced ? [...main, ...advanced] : main; })() : [];
  const fieldError = (key: string): string | undefined => {
    const problem = form.errors[key];
    if (typeof problem === 'string') return problem;
    return serverErrors[key];
  };
  const otherErrors = Object.entries(serverErrors).filter(([key]) => !shown.some(e => e.key === key));
  const lastLabel = page?.id === 'overview' || isLast ? t('plugins.setupFinish') : t('plugins.setupNext');

  return (
    <Modal
      open
      onClose={() => void close()}
      closeOnBackdrop={false}
      size="lg"
      title={t('plugins.setupTitle', { title })}
      actions={
        onFinish ? (
          <button type="button" onClick={onClose} className={PRIMARY_BUTTON}>{t('plugins.setupClose')}</button>
        ) : (
          <>
            {unfinished
              ? <button type="button" onClick={() => void close()} disabled={busy} className={`${SECONDARY_BUTTON} mr-auto`}>{t('plugins.setupSkip')}</button>
              : <button type="button" onClick={() => void close()} disabled={busy} className={`${SECONDARY_BUTTON} mr-auto`}>{t('plugins.setupClose')}</button>}
            {pageIndex > 0 && (
              <button type="button" disabled={busy} onClick={() => { setPageId(pages[pageIndex - 1].id); setFailure(null); setNotice(null); }} className={SECONDARY_BUTTON}>
                {t('plugins.setupBack')}
              </button>
            )}
            <SubmitButton form={form} labels={labels} disabled={busy} savingLabel={lastLabel} className={PRIMARY_BUTTON}>
              {busy && <Spinner />}
              {lastLabel}
            </SubmitButton>
          </>
        )
      }
    >
      <div className="space-y-4 text-sm">
        {stepList}
        {onFinish ? (
          <FinishPage view={view} pages={pages} granted={granted}
            restart={view.restartRequired && !restartDismissed ? (
              <RestartNotice message={t('plugins.setupRestartMessage', { title })} onDismiss={() => setRestartDismissed(true)} />
            ) : null} />
        ) : (
          <form id={form.formId} onSubmit={form.handleSubmit(() => save(isLast || page?.id === 'overview'))} noValidate className="space-y-4">
            {pageIndex === 0 && <Intro view={view} />}
            {page && STEP_HINT[page.id] && <p className="text-xs text-subtle">{t(STEP_HINT[page.id] as MessageKey)}</p>}
            {failure && <FailureNotice title={failure.title} message={failure.message} />}
            {notice && <p role="alert" data-testid="setup-notice" className="rounded-lg border border-warning/40 bg-warning/[0.06] px-3 py-2 text-xs text-warning">{notice}</p>}
            {otherErrors.length > 0 && (
              <ErrorState compact title={t('plugins.setupRejected', { message: otherErrors.map(([k, m]) => `${k}: ${m}`).join('; ') })} />
            )}
            {page && page.id !== 'permissions' && shown.length > 0 && (
              <div className="divide-y divide-border rounded-lg border border-border">
                {groupRuns(shown).map(run => (
                  <div key={run.group ?? '\u0000'} className="divide-y divide-border">
                    {run.group && <h4 className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-subtle bg-control">{run.group}</h4>}
                    {run.entries.map(entry => (
                      <SettingRow key={entry.key} idBase={hintId} entry={entry} edit={current[entry.key]} error={fieldError(entry.key)} disabled={busy}
                        onEdit={edit => setEdit(entry.key, edit)} />
                    ))}
                  </div>
                ))}
              </div>
            )}
            {page && advancedList.length > 0 && (
              <button type="button" aria-expanded={showAdvanced} disabled={advancedForced} onClick={() => setAdvancedOpen(open => !open)}
                className="text-xs text-muted hover:text-text disabled:cursor-default rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                {showAdvanced ? '▾' : '▸'} {showAdvanced ? t('plugins.setupHideAdvanced') : t('plugins.setupShowAdvanced', { count: advancedList.length })}
              </button>
            )}
            {page?.id === 'permissions' && (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {(view.permissions ?? []).map(permission => (
                  <li key={permission.name} data-permission={permission.name} className="px-3 py-2.5 flex flex-col md:flex-row md:items-start gap-2 md:gap-4">
                    <div className="md:w-52 shrink-0 min-w-0">
                      <div className="font-mono text-xs text-text break-all">{permission.name}</div>
                      {permission.description && <div className="text-[11px] text-subtle mt-0.5">{permission.description}</div>}
                    </div>
                    <div className="flex-1 min-w-0">
                      <MultiSelect
                        id={`${hintId}-perm-${permission.name}`}
                        label={t('plugins.setupGroupsOf', { permission: permission.name })}
                        size="md"
                        width="auto"
                        disabled={busy}
                        options={(view.groups ?? []).map(g => ({ value: g.name, label: g.name, description: g.description }))}
                        value={grants[permission.name] ?? []}
                        onChange={groups => setGrants(prev => ({ ...prev, [permission.name]: groups }))}
                        placeholder={t('plugins.setupNoGroups')}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </form>
        )}
      </div>
    </Modal>
  );
}

/** The intro and the "Setup guide" link the plugin's manifest gives, on the first step. */
function Intro({ view }: { view: PluginSetupView }) {
  const { t } = useI18n();
  if (!view.intro && !view.docs) return null;
  return (
    <div className="space-y-1">
      {view.intro && <p data-testid="setup-intro" className="text-text">{view.intro}</p>}
      {view.docs && <a href={view.docs} target="_blank" rel="noopener noreferrer" className="text-xs text-accent hover:underline">{t('plugins.setupGuide')} ↗</a>}
    </div>
  );
}

function SettingRow({ idBase, entry, edit, error, disabled, onEdit }: {
  idBase: string;
  entry: ConfigEntry;
  edit: Edit | undefined;
  error: string | undefined;
  disabled: boolean;
  onEdit: (edit: Edit | undefined) => void;
}) {
  const id = `${idBase}-${entry.key}`;
  return (
    <div data-setting={entry.key} className="px-3 py-2.5 flex flex-col md:flex-row md:items-start gap-2 md:gap-4">
      <div className="md:w-52 shrink-0 min-w-0">
        <label htmlFor={id} className="block text-sm text-text break-words">
          {entry.label}
          {entry.required && <span aria-hidden> *</span>}
        </label>
        {entry.label !== entry.key && <div className="text-[11px] font-mono text-subtle break-all">{entry.key}</div>}
        {entry.description && <div className="text-[11px] text-subtle mt-0.5">{entry.description}</div>}
      </div>
      <div className="flex-1 min-w-0 space-y-1">
        <ConfigInput id={id} entry={entry} edit={edit} onEdit={onEdit} disabled={disabled} error={error} />
        {error && <div role="alert" className="text-xs text-error">{error}</div>}
      </div>
    </div>
  );
}

/** What was set, what is still missing, and the restart. */
function FinishPage({ view, pages, granted, restart }: {
  view: PluginSetupView;
  pages: SetupPage[];
  granted: Record<string, string[]>;
  restart: ReactNode;
}) {
  const { t } = useI18n();
  const entries = pages.flatMap(p => p.entries);
  const text = (entry: ConfigEntry): string => {
    if (entry.type === 'secret' || entry.sensitive) {
      return entry.secretRef ? t('plugins.setupSavedSecret', { name: entry.secretRef }) : entry.isSet ? t('plugins.setupSecretSet') : t('plugins.setupNotSet');
    }
    if (entry.type === 'connection') {
      const name = entry.resolved?.name ?? (typeof entry.value === 'string' ? entry.value : '');
      return name || t('plugins.setupDefaultConnection');
    }
    return displayValue(entry.value);
  };
  const labels = Object.fromEntries(view.entries.map(e => [e.key, e.label || e.key]));
  return (
    <div data-testid="setup-finish" className="space-y-4">
      <p className="font-medium text-heading">{t('plugins.setupDoneTitle', { title: view.title })}</p>
      {entries.length > 0 && (
        <section className="space-y-1">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-subtle">{t('plugins.setupWhatWasSet')}</h3>
          <dl className="divide-y divide-border rounded-lg border border-border text-xs">
            {entries.map(entry => (
              <div key={entry.key} className="px-3 py-1.5 flex flex-wrap gap-x-3">
                <dt className="text-muted">{entry.label || entry.key}</dt>
                <dd className="text-text font-mono break-all">{text(entry)}</dd>
              </div>
            ))}
            {Object.entries(granted).map(([permission, groups]) => (
              <div key={permission} className="px-3 py-1.5 flex flex-wrap gap-x-3">
                <dt className="text-muted font-mono">{permission}</dt>
                <dd className="text-text">{groups.join(', ')}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <p data-testid="setup-missing" className={`text-xs ${view.missing.length > 0 ? 'text-warning' : 'text-subtle'}`}>
        {view.missing.length > 0 ? t('plugins.setupStillMissing', { keys: view.missing.map(k => labels[k] ?? k).join(', ') }) : t('plugins.setupNothingMissing')}
      </p>
      {!view.applied && <p className="text-xs text-subtle">{t('plugins.setupAppliedLater', { title: view.title })}</p>}
      {restart}
    </div>
  );
}
