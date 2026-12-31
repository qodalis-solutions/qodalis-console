import { useState } from 'react';
import { Badge, Switch, useApi, useAsync, useConfirm, useConsole, FormField, useForm, SubmitButton, EmptyState, ErrorState, SkeletonText } from '@qodalis/console-kit';
import type { SiteScript, SiteScriptPreset } from '@qodalis/site-engine';
import { getAllPages, isCode, updateSite, type Site } from './api';
import { useErrorText } from './errors';
import { useI18n, type MessageKey } from './i18n';
import { Icon } from './icons';
import { Screen, SectionHeader, ListTable, NameCell } from './layout';
import ScriptDialog from './ScriptDialog';
import ThemeScriptNote from './ThemeScriptNote';
import ShareConsoleWarning from './ShareConsoleWarning';
import PackWarnings from './PackWarnings';
import { getScriptPresets } from './scriptsApi';
import { MAX_SITE_SCRIPTS, needsConsentTexts, newScript, pagesSummary } from './scriptsView';
import type { TabProps } from './SitePanel';
import { BUTTON, CARD, INPUT, PRIMARY_BUTTON } from './ui';
import { Modal } from '@qodalis/console-kit';

/**
 * Settings → Scripts: the scripts the site's owner added to every visitor's browser (analytics, a chat widget, their own code): a list with an on/off switch each, "Add script" (a preset card,
 * "External script" or "Custom code"), and the consent banner's texts once a script has a consent category. Without `site:scripts` the list is read-only, with the reason.
 */
export default function ScriptsSettings({ site, can, reloadSite, open }: TabProps) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const errorText = useErrorText();
  const { confirm, dialog } = useConfirm();
  const editable = !!can.scripts;
  const scripts: SiteScript[] = site.scripts ?? [];
  const presets = useAsync(() => getScriptPresets(api), [api]);
  const pages = useAsync(() => getAllPages(api, site.id), [api, site.id]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<{ script: SiteScript; isNew: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const presetOf = (id?: string) => (presets.data ?? []).find(p => p.id === id);

  /** Saves the whole list (the scripts are part of the site, saved with its revision). */
  const persist = async (next: SiteScript[]) => {
    await conflictAware(() => updateSite(api, site.id, { scripts: next, revision: site.revision }), reloadSite, t('site.scripts.conflict'));
    reloadSite();
  };
  const toggle = async (script: SiteScript, enabled: boolean) => {
    setBusy(script.id);
    try {
      await persist(scripts.map(s => (s.id === script.id ? { ...s, enabled } : s)));
    } catch (err) {
      notify(`${t('site.scripts.saveFailed')}: ${errorText(err)}`, 'error');
    } finally {
      setBusy(null);
    }
  };
  const remove = (script: SiteScript) =>
    void confirm({
      title: t('site.scripts.removeTitle', { name: script.name }),
      message: t('site.scripts.removeMessage'),
      confirmLabel: t('site.scripts.remove'),
      tone: 'danger',
      onConfirm: async () => {
        await persist(scripts.filter(s => s.id !== script.id));
        notify(t('site.scripts.removed', { name: script.name }), 'success');
      },
    });
  const save = async (script: SiteScript) => {
    const isNew = !scripts.some(s => s.id === script.id);
    await persist(isNew ? [...scripts, script] : scripts.map(s => (s.id === script.id ? script : s)));
    setEditing(null);
    notify(t('site.scripts.saved', { name: script.name }), 'success');
  };

  const pagesText = (s: SiteScript) => {
    const p = pagesSummary(s.pages);
    return p.mode === 'all' ? t('site.scripts.pages.all') : t(p.mode === 'only' ? 'site.scripts.pagesOnly' : 'site.scripts.pagesExcept', { count: p.count });
  };

  return (
    <Screen width="list">
      <section aria-label={t('site.nav.scripts')} className={`${CARD} space-y-4 p-5`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <SectionHeader title={t('site.nav.scripts')} description={t('site.scripts.hint')} />
          {editable && <button type="button" className={PRIMARY_BUTTON} disabled={scripts.length >= MAX_SITE_SCRIPTS} title={scripts.length >= MAX_SITE_SCRIPTS ? t('site.scripts.limit', { max: MAX_SITE_SCRIPTS }) : undefined} onClick={() => setAdding(true)}>{t('site.scripts.add')}</button>}
        </div>
        <ShareConsoleWarning site={site} onOpen={() => open('address')} />
        <ThemeScriptNote site={site} />
        <PackWarnings site={site} />
        {!editable && <p role="note" data-testid="scripts-readonly" className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">{t('site.scripts.readOnly')}</p>}
        <ListTable
          data={scripts}
          keyExtractor={s => s.id}
          emptyMessage={<EmptyState message={t('site.scripts.empty')} detail={editable ? t('site.scripts.emptyHint') : undefined} action={editable ? <button type="button" className={BUTTON} onClick={() => setAdding(true)}>{t('site.scripts.add')}</button> : undefined} />}
          columns={[
            {
              key: 'name',
              header: t('site.scripts.name'),
              render: s => (
                <NameCell meta={<><span>{t(`site.scripts.kind.${s.kind}` as MessageKey)}</span><span>{pagesText(s)}</span></>}>
                  {editable ? <button type="button" className="font-medium text-heading hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded" onClick={() => setEditing({ script: s, isNew: false })}>{s.name}</button> : <span className="font-medium text-heading">{s.name}</span>}
                </NameCell>
              ),
            },
            { key: 'kind', header: t('site.scripts.kind'), render: s => <span className="text-sm text-muted">{s.kind === 'preset' ? (presetOf(s.preset)?.label ?? s.preset) : t(`site.scripts.kind.${s.kind}` as MessageKey)}</span> },
            { key: 'where', header: t('site.scripts.placement'), render: s => <span className="text-sm text-muted">{t(`site.scripts.placement.${s.placement}` as MessageKey)}</span> },
            { key: 'pages', header: t('site.scripts.pages'), render: s => <span className="text-sm text-muted">{pagesText(s)}</span> },
            { key: 'consent', header: t('site.scripts.consent'), render: s => (s.consent === 'none' ? <span className="text-sm text-subtle">—</span> : <Badge variant="info">{t(`site.scripts.consent.${s.consent}` as MessageKey)}</Badge>) },
            {
              key: 'on',
              header: t('site.scripts.enabledShort'),
              render: s => <Switch checked={s.enabled} disabled={!editable || busy !== null} aria-label={t('site.scripts.switch', { name: s.name })} label={<span className="sr-only">{t('site.scripts.switch', { name: s.name })}</span>} onChange={on => void toggle(s, on)} />,
            },
            {
              key: 'actions',
              header: '',
              render: s => (editable ? <button type="button" className={BUTTON} onClick={() => remove(s)}>{t('site.scripts.remove')}</button> : null),
            },
          ]}
        />
      </section>

      {needsConsentTexts(scripts) && <ConsentTexts site={site} editable={editable} reloadSite={reloadSite} />}

      {adding && (
        <AddScriptDialog
          presets={presets.data ?? []}
          loading={presets.loading && !presets.data}
          onClose={() => setAdding(false)}
          onPick={(kind, preset) => { setAdding(false); setEditing({ script: newScript(kind, scripts, preset), isNew: true }); }}
        />
      )}
      {editing && (
        pages.data ? (
          <ScriptDialog script={editing.script} isNew={editing.isNew} preset={presetOf(editing.script.preset)} scripts={scripts} pages={pages.data} onSave={save} onClose={() => setEditing(null)} />
        ) : pages.error ? (
          <Modal open size="sm" title={t('site.scripts.addTitle', { kind: editing.script.name })} onClose={() => setEditing(null)}><ErrorState error={pages.error} onRetry={pages.refetch} /></Modal>
        ) : (
          <Modal open size="sm" title={t('site.scripts.addTitle', { kind: editing.script.name })} onClose={() => setEditing(null)}><SkeletonText lines={3} /></Modal>
        )
      )}
      {dialog}
    </Screen>
  );
}

/** The first dialog of "Add script": the presets as cards, then External script and Custom code. */
function AddScriptDialog({ presets, loading, onPick, onClose }: { presets: SiteScriptPreset[]; loading: boolean; onPick: (kind: SiteScript['kind'], preset?: SiteScriptPreset) => void; onClose: () => void }) {
  const { t } = useI18n();
  const card = 'flex w-full flex-col items-start gap-1 rounded-xl border border-border bg-control p-3 text-left transition-colors hover:border-primary/50 hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
  return (
    <Modal open size="lg" title={t('site.scripts.addHeading')} onClose={onClose}>
      <div className="space-y-4">
        <section aria-label={t('site.scripts.presets')} className="space-y-2">
          <h3 className="text-sm font-semibold text-heading">{t('site.scripts.presets')}</h3>
          {loading ? <div role="status" className="h-24 animate-pulse rounded-lg bg-control" /> : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {presets.map(p => (
                <li key={p.id}><button type="button" className={card} onClick={() => onPick('preset', p)}><span className="text-sm font-medium text-heading">{p.label}</span><span className="text-xs text-muted">{p.description}</span></button></li>
              ))}
            </ul>
          )}
        </section>
        <section aria-label={t('site.scripts.others')} className="space-y-2">
          <h3 className="text-sm font-semibold text-heading">{t('site.scripts.others')}</h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            <li><button type="button" className={card} onClick={() => onPick('external')}><span className="flex items-center gap-2 text-sm font-medium text-heading"><Icon name="external" className="h-4 w-4" />{t('site.scripts.kind.external')}</span><span className="text-xs text-muted">{t('site.scripts.kind.externalHint')}</span></button></li>
            <li><button type="button" className={card} onClick={() => onPick('code')}><span className="flex items-center gap-2 text-sm font-medium text-heading"><Icon name="scripts" className="h-4 w-4" />{t('site.scripts.kind.code')}</span><span className="text-xs text-muted">{t('site.scripts.kind.codeHint')}</span></button></li>
          </ul>
        </section>
      </div>
    </Modal>
  );
}

/** A save that came back 409 `conflict` (the site changed since this screen read it): the site is read again, and the person is told nothing was saved, so the screen shows the real state. */
async function conflictAware<T>(save: () => Promise<T>, reload: () => void, message: string): Promise<T> {
  try {
    return await save();
  } catch (err) {
    if (isCode(err, 'conflict', 409)) {
      reload();
      throw Object.assign(new Error(message), { cause: err });
    }
    throw err;
  }
}

type ConsentForm = { text: string; accept: string; reject: string };

/** The texts of the consent banner (shown once a script has a consent category): empty is the default text in the site's language. */
function ConsentTexts({ site, editable, reloadSite }: { site: Site; editable: boolean; reloadSite: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const initial: ConsentForm = { text: site.consent?.text ?? '', accept: site.consent?.accept ?? '', reject: site.consent?.reject ?? '' };
  const form = useForm<ConsentForm>({
    initial,
    rules: { text: [v => ([...v].length > 400 ? t('site.scripts.consentTexts.tooLong', { max: 400 }) : null)], accept: [v => ([...v].length > 40 ? t('site.scripts.consentTexts.tooLong', { max: 40 }) : null)], reject: [v => ([...v].length > 40 ? t('site.scripts.consentTexts.tooLong', { max: 40 }) : null)] },
  });
  const save = async (v: ConsentForm) => {
    const consent = Object.fromEntries(Object.entries(v).filter(([, x]) => x.trim() !== '').map(([k, x]) => [k, x.trim()]));
    await conflictAware(() => updateSite(api, site.id, { consent, revision: site.revision }), reloadSite, t('site.scripts.conflict'));
    form.reset(v);
    notify(t('site.scripts.consentTexts.saved'), 'success');
    reloadSite();
  };
  return (
    <section aria-label={t('site.scripts.consentTexts')} className={`${CARD} space-y-4 p-5`}>
      <SectionHeader title={t('site.scripts.consentTexts')} description={t('site.scripts.consentTexts.hint')} />
      <form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate className="space-y-3">
        <fieldset disabled={!editable} className="space-y-3">
          <FormField form={form} name="text" label={t('site.scripts.consentTexts.text')}>{p => <textarea {...p} rows={3} className={`${INPUT} resize-y`} />}</FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField form={form} name="accept" label={t('site.scripts.consentTexts.accept')}>{p => <input {...p} className={INPUT} autoComplete="off" />}</FormField>
            <FormField form={form} name="reject" label={t('site.scripts.consentTexts.reject')}>{p => <input {...p} className={INPUT} autoComplete="off" />}</FormField>
          </div>
        </fieldset>
        {editable && <SubmitButton form={form} labels={{ text: t('site.scripts.consentTexts.text'), accept: t('site.scripts.consentTexts.accept'), reject: t('site.scripts.consentTexts.reject') }} requireDirty>{t('site.scripts.consentTexts.save')}</SubmitButton>}
        {form.submitError && <p role="alert" className="text-xs text-error break-words">{form.submitError}</p>}
      </form>
    </section>
  );
}
