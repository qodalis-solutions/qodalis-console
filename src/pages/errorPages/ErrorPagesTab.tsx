import { useEffect, useMemo, useRef, useState } from 'react';
import { CodeEditor, ErrorState, SkeletonTable, Switch } from '@qodalis/console-kit';
import Badge from '../../components/Badge';
import PageTabs, { type PageTab } from '../../components/PageTabs';
import { useConfirm } from '../../components/useConfirm';
import { useExtensions } from '../../context/ExtensionsContext';
import { ConfigConflictError, ConfigValidationError } from '../../api/config';
import { ERROR_PAGES_CHANGED, getErrorPageDefaults, getErrorPageSettings, saveErrorPageSettings, type ErrorPageDefault } from '../../api/errorPages';
import { useApi } from '../../hooks/useApi';
import { useLeaveGuard } from '../../hooks/useLeaveGuard';
import { useI18n } from '../../i18n';
import {
  ERROR_PAGE_KINDS, ERROR_PAGE_MAX_BYTES, byteLength, pageProblem, previewDocument, problemMessage, refusalMessage, type ErrorPageKind,
  type ErrorPageSetting,
} from './errorPagesView';

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const PRIMARY = 'px-3 py-1.5 text-xs rounded-lg bg-primary hover:bg-primary-hover text-on-primary transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const TOKENS = ['{{path}}', '{{status}}', '{{serverName}}', '{{homeUrl}}'];

const LABELS: Record<ErrorPageSetting, 'errorPages.kind404' | 'errorPages.kind403' | 'errorPages.kind500' | 'errorPages.kind503'> = {
  notFound: 'errorPages.kind404', noAccess: 'errorPages.kind403', serverError: 'errorPages.kind500', maintenancePage: 'errorPages.kind503',
};

/**
 * System → Error pages: the four pages the server answers itself in a browser (404, 403, 500 and the 503 Maintenance
 * page), each with a code editor beside a sandboxed live preview, and the Maintenance switch. Saved in section
 * `errorPages` of the `console` settings; without `config:write` the screen is read-only.
 */
export default function ErrorPagesTab() {
  const { t, locale } = useI18n();
  const { hasPermission } = useExtensions();
  const settings = useApi(getErrorPageSettings, []);
  const defaults = useApi(() => getErrorPageDefaults(locale), [locale]);
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [active, setActive] = useState<ErrorPageSetting>('notFound');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [refusals, setRefusals] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [maintenanceBusy, setMaintenanceBusy] = useState(false);
  const [maintenanceFailure, setMaintenanceFailure] = useState<string | null>(null);
  const data = settings.data;
  const canEdit = hasPermission('config:write') && data?.writable !== false;

  const textOf = (setting: ErrorPageSetting) => drafts[setting] ?? data?.pages[setting] ?? '';
  const changed = (setting: ErrorPageSetting) => (drafts[setting] ?? null) !== null && (drafts[setting] ?? '').trim() !== (data?.pages[setting] ?? '').trim();
  const dirtyKinds = ERROR_PAGE_KINDS.filter(k => changed(k.setting));
  const problems = useMemo(
    () => Object.fromEntries(ERROR_PAGE_KINDS.map(k => [k.setting, pageProblem(drafts[k.setting] ?? data?.pages[k.setting] ?? '')])),
    [drafts, data],
  );
  const invalid = dirtyKinds.some(k => problems[k.setting] !== null);
  const [view, setView] = useState<'desktop' | 'phone'>('desktop');
  const [boxWidth, setBoxWidth] = useState(640);
  const observer = useRef<ResizeObserver | null>(null);
  // The preview box's width, followed as the screen is resized (the frame is scaled to fit it)
  const box = (el: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el) return;
    setBoxWidth(el.clientWidth || 640);
    if (typeof ResizeObserver === 'undefined') return;
    observer.current = new ResizeObserver(() => setBoxWidth(el.clientWidth || 640));
    observer.current.observe(el);
  };
  useEffect(() => () => observer.current?.disconnect(), []);
  const leaveDialog = useLeaveGuard(dirtyKinds.length > 0);

  // A refusal belongs to the text it was given for: editing the page clears it
  useEffect(() => { setRefusals(r => (Object.keys(r).length ? {} : r)); }, [drafts]);

  if (settings.loading && !data) return <SkeletonTable rows={4} columns={3} />;
  if (!data) return <ErrorState title={t('errorPages.loadFailed')} error={settings.error} onRetry={settings.refetch} />;

  const announce = () => window.dispatchEvent(new Event(ERROR_PAGES_CHANGED));
  const describe = (err: unknown) => (err instanceof Error ? err.message : String(err));

  const save = async () => {
    setSaving(true);
    setFailure(null);
    setRefusals({});
    const changes = Object.fromEntries(dirtyKinds.map(k => [k.setting, (drafts[k.setting] ?? '').trim() ? drafts[k.setting] : null]));
    try {
      await saveErrorPageSettings(changes, data.version);
      setDrafts({});
      await settings.refetch();
      announce();
    } catch (err) {
      if (err instanceof ConfigValidationError) {
        setRefusals(err.errors);
        const first = ERROR_PAGE_KINDS.find(k => err.errors[k.setting]);
        if (first) setActive(first.setting);
      } else if (err instanceof ConfigConflictError) {
        setFailure(t('errorPages.conflict'));
      } else setFailure(describe(err));
    } finally {
      setSaving(false);
    }
  };

  const reset = async (kind: ErrorPageKind) => {
    const ok = await confirm({
      title: t('errorPages.resetTitle', { page: t(LABELS[kind.setting]) }),
      message: t('errorPages.resetMessage'),
      confirmLabel: t('errorPages.reset'),
      tone: 'danger',
    });
    if (!ok) return;
    setFailure(null);
    try {
      await saveErrorPageSettings({ [kind.setting]: null }, data.version);
      setDrafts(d => Object.fromEntries(Object.entries(d).filter(([key]) => key !== kind.setting)));
      await settings.refetch();
      announce();
    } catch (err) {
      setFailure(err instanceof ConfigConflictError ? t('errorPages.conflict') : describe(err));
    }
  };

  const toggleMaintenance = async () => {
    const turnOn = !data.maintenance;
    if (turnOn) {
      const ok = await confirm({
        title: t('errorPages.maintenanceConfirmTitle'),
        message: t('errorPages.maintenanceConfirmMessage'),
        confirmLabel: t('errorPages.maintenanceTurnOn'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    setMaintenanceBusy(true);
    setMaintenanceFailure(null);
    try {
      await saveErrorPageSettings({ maintenance: turnOn }, data.version);
      await settings.refetch();
      announce();
    } catch (err) {
      setMaintenanceFailure(err instanceof ConfigConflictError ? t('errorPages.conflict') : describe(err));
    } finally {
      setMaintenanceBusy(false);
    }
  };

  const frame = view === 'phone' ? { w: 390, h: 800 } : { w: 1280, h: 800 };
  const scale = Math.min(1, boxWidth / frame.w);
  const kind = ERROR_PAGE_KINDS.find(k => k.setting === active) ?? ERROR_PAGE_KINDS[0];
  const text = textOf(kind.setting);
  const custom = data.pages[kind.setting] !== null;
  const builtIn: ErrorPageDefault | undefined = defaults.data?.find(d => d.setting === kind.setting || d.status === kind.status);
  const preview = previewDocument(text.trim() ? text : builtIn?.html ?? '', kind.status);
  const bytes = byteLength(text);
  const problem = problems[kind.setting];
  const refusal = refusals[kind.setting];
  const tabs: PageTab<ErrorPageSetting>[] = ERROR_PAGE_KINDS.map(k => ({ id: k.setting, label: `${t(LABELS[k.setting])}${changed(k.setting) ? ' •' : ''}` }));

  return (
    <div className="space-y-4">
      {leaveDialog}
      {confirmDialog}
      <p className="text-sm text-muted max-w-3xl">{t('errorPages.intro')}</p>

      <section aria-labelledby="error-pages-maintenance" className={`rounded-xl border p-4 space-y-2 ${data.maintenance ? 'border-warning/40 bg-warning/10' : 'border-border bg-surface'}`}>
        <div className="flex flex-wrap items-center gap-3">
          <h3 id="error-pages-maintenance" className="text-sm font-medium text-heading">{t('errorPages.maintenance')}</h3>
          <Badge variant={data.maintenance ? 'warning' : 'neutral'}>{data.maintenance ? t('errorPages.maintenanceOn') : t('errorPages.maintenanceOff')}</Badge>
          <Switch
            checked={data.maintenance}
            onChange={() => toggleMaintenance()}
            aria-label={t('errorPages.maintenance')}
            disabled={!canEdit || maintenanceBusy}
            className="ml-auto"
          />
        </div>
        <p className="text-xs text-muted max-w-3xl">{t('errorPages.maintenanceHelp')}</p>
        {maintenanceFailure && <p role="alert" className="text-xs text-error">{maintenanceFailure}</p>}
      </section>

      <PageTabs tabs={tabs} active={active} label={t('errorPages.kinds')} idPrefix="error-pages" onSelect={setActive} />
      <div role="tabpanel" id={`error-pages-panel-${active}`} aria-labelledby={`error-pages-tab-${active}`} className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={custom ? 'info' : 'neutral'}>{custom ? t('errorPages.stateCustom') : t('errorPages.stateDefault')}</Badge>
          {changed(kind.setting) && <Badge variant="warning">{t('errorPages.unsaved')}</Badge>}
          <div className="ml-auto flex flex-wrap gap-2">
            <button type="button" className={BUTTON} disabled={!canEdit || !builtIn} onClick={() => builtIn && setDrafts(d => ({ ...d, [kind.setting]: builtIn.html }))}>{t('errorPages.startFromDefault')}</button>
            <button type="button" className={`${BUTTON} text-error`} disabled={!canEdit || !custom} onClick={() => reset(kind)}>{t('errorPages.reset')}</button>
          </div>
        </div>
        <p className="text-xs text-muted">
          {t('errorPages.tokens')} {TOKENS.map(tok => <code key={tok} className="mx-0.5 px-1 rounded bg-control font-mono">{tok}</code>)}
        </p>
        {!canEdit && <p className="text-xs text-muted" role="note">{t('errorPages.readOnly')}</p>}

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <CodeEditor
              language="html"
              label={t('errorPages.editorLabel', { page: t(LABELS[kind.setting]) })}
              value={text}
              onChange={value => setDrafts(d => ({ ...d, [kind.setting]: value }))}
              readOnly={!canEdit}
              placeholder={t('errorPages.placeholder')}
              minHeight="18rem"
            />
            <div className="flex flex-wrap items-center gap-x-3 text-xs">
              <span data-testid="error-page-size" className={bytes > ERROR_PAGE_MAX_BYTES ? 'text-error' : 'text-subtle'}>
                {t('errorPages.size', { used: Math.ceil(bytes / 1024), max: ERROR_PAGE_MAX_BYTES / 1024 })}
              </span>
              {problem && <span role="alert" className="text-error">{t(problemMessage(problem).key, problemMessage(problem).params)}</span>}
            </div>
            {refusal && <p role="alert" className="text-xs text-error">{t('errorPages.refused')} {t(refusalMessage(refusal).key, refusalMessage(refusal).params)}</p>}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <p className="text-xs text-subtle mr-auto">{t('errorPages.preview')}{!text.trim() && builtIn ? ` · ${t('errorPages.builtInPage')}` : ''}</p>
              <div role="group" aria-label={t('errorPages.preview')} className="inline-flex rounded-lg border border-border overflow-hidden text-xs">
                {(['desktop', 'phone'] as const).map(v => (
                  <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`px-2.5 py-1 ${view === v ? 'bg-primary/15 text-heading' : 'text-muted hover:bg-control-hover'}`}>
                    {t(v === 'desktop' ? 'errorPages.viewDesktop' : 'errorPages.viewPhone')}
                  </button>
                ))}
              </div>
            </div>
            <div ref={box} className="w-full overflow-hidden rounded-lg border border-border bg-white" style={{ height: frame.h * scale }}>
              <iframe
                title={t('errorPages.previewTitle', { page: t(LABELS[kind.setting]) })}
                sandbox=""
                srcDoc={preview}
                scrolling="no"
                className="block border-0 bg-white"
                style={{ width: frame.w, height: frame.h, transform: `scale(${scale})`, transformOrigin: 'top left' }}
              />
            </div>
          </div>
        </div>

        {failure && <p role="alert" className="text-xs text-error">{failure}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={PRIMARY} disabled={!canEdit || saving || dirtyKinds.length === 0 || invalid} onClick={save}>
            {saving ? t('errorPages.saving') : t('errorPages.save')}
          </button>
          <button type="button" className={BUTTON} disabled={saving || dirtyKinds.length === 0} onClick={() => { setDrafts({}); setRefusals({}); }}>{t('errorPages.discard')}</button>
        </div>
      </div>
    </div>
  );
}
