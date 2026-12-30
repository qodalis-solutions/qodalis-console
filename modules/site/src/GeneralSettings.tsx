import MaintenanceSettings from './MaintenanceSettings';
import { useEffect, useMemo, useState } from 'react';
import { FormField, SelectField, maxLength, required, useApi, useAsync, useConsole, useForm, useUnsavedChanges } from '@qodalis/console-kit';
import { getAllMenus, updateSite, type Site } from './api';
import { useI18n, type MessageKey } from './i18n';
import MediaPicker from './pickers/MediaPicker';
import MediaFolderSettings from './MediaFolderSettings';
import { CONSOLE_LANGUAGES, OTHER_LANGUAGES, languageLabel, siteChanges, siteFormFrom, tooLong, usesBuiltInChrome, validateLanguage, type SettingsProblem, type SiteForm } from './settingsView';
import type { TabProps } from './SitePanel';
import { CARD, INPUT, LINK, TEXTAREA } from './ui';
import { Collapsible, SaveBar } from './uiParts';
import { Screen, SectionHeader } from './layout';

/** Settings → General: the name (and the optional title for the browser tab), description, language, logo and favicon; the built-in header and footer's menus and text. */
export default function GeneralSettings({ site, can, reloadSite, open }: TabProps) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const editable = can.design;
  // The site as last saved: the base of what "changed" means (the prop follows after reloadSite)
  const [saved, setSaved] = useState<Site>(site);
  useEffect(() => setSaved(site), [site]);
  const builtIn = usesBuiltInChrome(saved);
  const menus = useAsync(() => (builtIn ? getAllMenus(api, saved.id) : Promise.resolve([])), [api, saved.id, builtIn]);
  const problem = (code: SettingsProblem | null) => (code ? t(`site.settings.problem.${code}` as MessageKey) : null);
  const form = useForm<SiteForm>({
    initial: siteFormFrom(saved),
    rules: {
      name: [required(), maxLength(200)],
      titleOverride: [v => tooLong(200)(v)],
      description: [v => tooLong(500)(v)],
      language: [required(), v => problem(validateLanguage(v))],
      footerText: [v => tooLong(2000)(v)],
    },
  });
  useUnsavedChanges(editable && form.dirty);
  const [advancedOpen, setAdvancedOpen] = useState(saved.title !== '' && saved.title !== saved.name);
  const languages = useMemo(() => [...CONSOLE_LANGUAGES, ...OTHER_LANGUAGES].map(code => ({ value: code, label: languageLabel(code) })), []);
  const menuOptions = [{ value: '', label: t('site.settings.noMenu') }, ...(menus.data ?? []).map(m => ({ value: m.id, label: m.name }))];
  const labels = { name: t('site.settings.name'), titleOverride: t('site.settings.titleOverride'), description: t('site.settings.description'), language: t('site.settings.language'), footerText: t('site.settings.footerText') };

  const save = async (values: SiteForm) => {
    const changes = siteChanges(saved, values);
    if (Object.keys(changes).length === 0) return;
    const updated = await updateSite(api, saved.id, changes);
    setSaved(updated);
    form.reset(siteFormFrom(updated));
    notify(t('site.settings.saved'), 'success');
    reloadSite();
  };

  return (
    <Screen width="form">
      <section aria-label={t('site.nav.general')} className={`${CARD} space-y-4 p-5`}>
        <SectionHeader title={t('site.nav.general')} description={t('site.settings.siteHint')} />
        <form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate className="space-y-3">
          {!editable && <p role="note" className="text-xs text-muted">{t('site.settings.siteReadOnly')}</p>}
          <fieldset className="space-y-3" disabled={!editable}>
            <FormField form={form} name="name" label={t('site.settings.name')} hint={t('site.settings.nameHint')} required>
              {p => <input {...p} className={INPUT} autoComplete="off" />}
            </FormField>
            <FormField form={form} name="description" label={t('site.settings.description')} hint={t('site.settings.descriptionHint')}>
              {p => <textarea {...p} rows={3} className={`${TEXTAREA} font-sans`} />}
            </FormField>
            <SelectField form={form} name="language" label={t('site.settings.language')} hint={t('site.settings.languageHint')} required disabled={!editable} options={languages} searchable />
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField form={form} name="logoMediaId" label={t('site.settings.logo')}>
                {p => <MediaPicker variant="image" id={p.id} siteId={saved.id} label={t('site.settings.logo')} value={p.value} onChange={id => form.setValue('logoMediaId', id)} disabled={!editable} imagesOnly aria-invalid={p['aria-invalid']} aria-describedby={p['aria-describedby']} />}
              </FormField>
              <FormField form={form} name="faviconMediaId" label={t('site.settings.favicon')}>
                {p => <MediaPicker variant="image" id={p.id} siteId={saved.id} label={t('site.settings.favicon')} value={p.value} onChange={id => form.setValue('faviconMediaId', id)} disabled={!editable} imagesOnly aria-invalid={p['aria-invalid']} aria-describedby={p['aria-describedby']} />}
              </FormField>
            </div>
            {builtIn && (
              <section aria-label={t('site.settings.builtIn')} className="rounded-lg border border-border p-3 space-y-3">
                <header>
                  <h3 className="text-sm font-medium text-heading">{t('site.settings.builtIn')}</h3>
                  <p className="text-xs text-muted">{t('site.settings.builtInHint')}</p>
                </header>
                <div className="grid gap-3 sm:grid-cols-2">
                  <SelectField form={form} name="headerMenuId" label={t('site.settings.headerMenu')} disabled={!editable} options={menuOptions} />
                  <SelectField form={form} name="footerMenuId" label={t('site.settings.footerMenu')} disabled={!editable} options={menuOptions} />
                </div>
                <FormField form={form} name="footerText" label={t('site.settings.footerText')} hint={t('site.settings.footerTextHint')}>
                  {p => <input {...p} className={INPUT} autoComplete="off" />}
                </FormField>
                <button type="button" className={`${LINK} text-xs`} onClick={() => open('chrome')}>{t('site.settings.designOwn')}</button>
              </section>
            )}
            <Collapsible title={t('site.settings.advanced')} open={advancedOpen} onToggle={setAdvancedOpen}>
              <FormField form={form} name="titleOverride" label={t('site.settings.titleOverride')} hint={t('site.settings.titleOverrideHint')}>
                {p => <input {...p} className={INPUT} autoComplete="off" placeholder={form.values.name} />}
              </FormField>
            </Collapsible>
          </fieldset>
          {form.submitError && <p role="alert" className="text-sm text-error break-words">{form.submitError}</p>}
          {editable && <SaveBar form={form} labels={labels} saveLabel={t('site.settings.save')} savingLabel={t('site.settings.saving')} />}
        </form>
      </section>
      <MaintenanceSettings site={site} can={can} reloadSite={reloadSite} />
      <MediaFolderSettings site={saved} canAdmin={can.admin} onSaved={updated => { setSaved(updated); reloadSite(); }} />
    </Screen>
  );
}
