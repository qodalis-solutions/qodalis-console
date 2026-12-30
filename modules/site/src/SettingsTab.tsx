import { useMemo, useState } from 'react';
import { FormDialog, FormField, SelectField, SubmitButton, Switch, maxLength, required, useApi, useAsync, useConsole, useForm } from '@qodalis/console-kit';
import { deleteSite, getAllMenus, isCode, updateSite, type Site } from './api';
import { useI18n, type MessageKey } from './i18n';
import { hasField, useErrorText } from './errors';
import MediaPicker from './pickers/MediaPicker';
import { useSiteData } from './pickers/data';
import { isMissingPart } from './partsView';
import { designPath } from './siteView';
import {
  addressChanges, addressFormFrom, CONSOLE_LANGUAGES, OTHER_LANGUAGES, siteChanges, siteFormFrom, tooLong, validateBaseUrl, validateHosts, validateLanguage, validatePrefix,
  type AddressForm, type SettingsProblem, type SiteForm,
} from './settingsView';
import type { TabProps } from './SitePanel';
import { BUTTON, CARD, INPUT, LINK, TEXTAREA } from './ui';

/** The site's settings: its texts and look (`site:design`), its address (`site:admin`) and deleting it (`site:admin`). */
export default function SettingsTab({ site, can, reloadSite }: TabProps) {
  const { t } = useI18n();
  // The site as last saved: the base of what "changed" means (the prop follows after reloadSite)
  const [saved, setSaved] = useState<Site>(site);
  const onSaved = (next: Site) => {
    setSaved(next);
    reloadSite();
  };
  return (
    <div className="space-y-6 max-w-3xl">
      <section aria-label={t('site.settings.site')} className={`${CARD} p-4 space-y-3`}>
        <header>
          <h2 className="text-sm font-medium text-heading">{t('site.settings.site')}</h2>
          <p className="text-xs text-muted">{t('site.settings.siteHint')}</p>
        </header>
        <SiteSection site={saved} editable={can.design} onSaved={onSaved} />
      </section>
      <section aria-label={t('site.settings.address')} className={`${CARD} p-4 space-y-3`}>
        <header>
          <h2 className="text-sm font-medium text-heading">{t('site.settings.address')}</h2>
          <p className="text-xs text-muted">{t('site.settings.addressHint')}</p>
        </header>
        {can.admin ? <AddressSection site={saved} onSaved={onSaved} /> : <AddressReadOnly site={saved} />}
      </section>
      {can.admin && <DangerZone site={saved} />}
    </div>
  );
}

/** The language's name in the viewer's language, with its code. */
function languageLabel(code: string): string {
  try {
    const name = new Intl.DisplayNames(undefined, { type: 'language' }).of(code);
    return name && name !== code ? `${name} (${code})` : code;
  } catch {
    return code;
  }
}

function SiteSection({ site, editable, onSaved }: { site: Site; editable: boolean; onSaved: (site: Site) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify, navigate } = useConsole();
  const headerParts = useSiteData('headerParts', site.id);
  const footerParts = useSiteData('footerParts', site.id);
  const menus = useAsync(() => getAllMenus(api, site.id), [api, site.id]);
  const problem = (code: SettingsProblem | null) => (code ? t(`site.settings.problem.${code}` as MessageKey) : null);
  const form = useForm<SiteForm>({
    initial: siteFormFrom(site),
    rules: {
      name: [required(), maxLength(200)],
      title: [required(), v => tooLong(200)(v)],
      description: [v => tooLong(500)(v)],
      language: [required(), v => problem(validateLanguage(v))],
      footerText: [v => tooLong(2000)(v)],
    },
  });
  const languages = useMemo(() => [...CONSOLE_LANGUAGES, ...OTHER_LANGUAGES].map(code => ({ value: code, label: languageLabel(code) })), []);
  const menuOptions = [{ value: '', label: t('site.settings.noMenu') }, ...(menus.data ?? []).map(m => ({ value: m.id, label: m.name }))];
  const chromeOptions = (parts: Array<{ id: string; name: string }> | null, current: string) => [
    { value: '', label: t('site.settings.chromeBuiltin') },
    ...(parts ?? []).map(p => ({ value: p.id, label: p.name })),
    ...(parts && current && isMissingPart(current, parts) ? [{ value: current, label: t('site.settings.chromeMissing') }] : []),
  ];
  const labels = { name: t('site.settings.name'), title: t('site.settings.title'), description: t('site.settings.description'), language: t('site.settings.language'), footerText: t('site.settings.footerText') };

  const save = async (values: SiteForm) => {
    const changes = siteChanges(site, values);
    if (Object.keys(changes).length === 0) return;
    const updated = await updateSite(api, site.id, changes);
    form.reset(siteFormFrom(updated));
    notify(t('site.settings.saved'), 'success');
    onSaved(updated);
  };

  return (
    <form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate className="space-y-3">
      {!editable && <p role="note" className="text-xs text-muted">{t('site.settings.siteReadOnly')}</p>}
      <fieldset className="space-y-3" disabled={!editable}>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField form={form} name="name" label={t('site.settings.name')} hint={t('site.settings.nameHint')} required>
            {p => <input {...p} className={INPUT} autoComplete="off" />}
          </FormField>
          <FormField form={form} name="title" label={t('site.settings.title')} hint={t('site.settings.titleHint')} required>
            {p => <input {...p} className={INPUT} autoComplete="off" />}
          </FormField>
        </div>
        <FormField form={form} name="description" label={t('site.settings.description')} hint={t('site.settings.descriptionHint')}>
          {p => <textarea {...p} rows={3} className={`${TEXTAREA} font-sans`} />}
        </FormField>
        <SelectField form={form} name="language" label={t('site.settings.language')} hint={t('site.settings.languageHint')} required disabled={!editable} options={languages} searchable />
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField form={form} name="logoMediaId" label={t('site.settings.logo')}>
            {p => <MediaPicker id={p.id} siteId={site.id} label={t('site.settings.logo')} value={p.value} onChange={id => form.setValue('logoMediaId', id)} disabled={!editable} imagesOnly aria-invalid={p['aria-invalid']} aria-describedby={p['aria-describedby']} />}
          </FormField>
          <FormField form={form} name="faviconMediaId" label={t('site.settings.favicon')}>
            {p => <MediaPicker id={p.id} siteId={site.id} label={t('site.settings.favicon')} value={p.value} onChange={id => form.setValue('faviconMediaId', id)} disabled={!editable} imagesOnly aria-invalid={p['aria-invalid']} aria-describedby={p['aria-describedby']} />}
          </FormField>
          <SelectField form={form} name="headerMenuId" label={t('site.settings.headerMenu')} disabled={!editable} options={menuOptions} />
          <SelectField form={form} name="footerMenuId" label={t('site.settings.footerMenu')} disabled={!editable} options={menuOptions} />
        </div>
        <FormField form={form} name="footerText" label={t('site.settings.footerText')} hint={t('site.settings.footerTextHint')}>
          {p => <input {...p} className={INPUT} autoComplete="off" />}
        </FormField>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField form={form} name="header" placeholder={t('site.settings.chromeBuiltin')} label={t('site.settings.header')} hint={editable ? t('site.settings.chromeHint') : t('site.settings.chromeNeedsDesign')} disabled={!editable} options={chromeOptions(headerParts.data, form.values.header)} />
          <SelectField form={form} name="footer" placeholder={t('site.settings.chromeBuiltin')} label={t('site.settings.footer')} hint={editable ? t('site.settings.chromeHint') : t('site.settings.chromeNeedsDesign')} disabled={!editable} options={chromeOptions(footerParts.data, form.values.footer)} />
        </div>
        <p className="text-xs">
          <button type="button" className={LINK} onClick={() => navigate(designPath(site.id, 'header'))}>{t('site.settings.editInDesign')}</button>
        </p>
      </fieldset>
      {form.submitError && <p role="alert" className="text-sm text-error break-words">{form.submitError}</p>}
      {editable && <SubmitButton form={form} labels={labels} requireDirty savingLabel={t('site.settings.saving')}>{t('site.settings.save')}</SubmitButton>}
    </form>
  );
}

function AddressSection({ site, onSaved }: { site: Site; onSaved: (site: Site) => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const problem = (code: SettingsProblem | null) => (code ? t(`site.settings.problem.${code}` as MessageKey) : null);
  const form = useForm<AddressForm>({
    initial: addressFormFrom(site),
    rules: {
      pathPrefix: [v => problem(validatePrefix(v.trim()))],
      hosts: [v => problem(validateHosts(v))],
      baseUrl: [v => problem(validateBaseUrl(v))],
    },
  });
  const labels = { pathPrefix: t('site.settings.pathPrefix'), hosts: t('site.settings.hosts'), baseUrl: t('site.settings.baseUrl') };

  const save = async (values: AddressForm) => {
    const changes = addressChanges(site, values);
    if (Object.keys(changes).length === 0) return;
    try {
      const updated = await updateSite(api, site.id, changes);
      form.reset(addressFormFrom(updated));
      notify(t('site.settings.saved'), 'success');
      onSaved(updated);
    } catch (err) {
      if (isCode(err, 'address_taken')) {
        const message = errorText(err);
        if ('pathPrefix' in changes) form.setServerError('pathPrefix', message);
        if ('hosts' in changes) form.setServerError('hosts', message);
        if (!('pathPrefix' in changes) && !('hosts' in changes)) form.setServerError('pathPrefix', message);
        return;
      }
      if (hasField(err)) throw err;
      return void form.setSubmitError(errorText(err));
    }
  };

  return (
    <form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate className="space-y-3">
      <FormField form={form} name="pathPrefix" label={t('site.settings.pathPrefix')} hint={t('site.settings.pathPrefixHint')}>
        {p => <input {...p} className={`${INPUT} font-mono`} autoComplete="off" spellCheck={false} placeholder="/blog" />}
      </FormField>
      <FormField form={form} name="hosts" label={t('site.settings.hosts')} hint={t('site.settings.hostsHint')}>
        {p => <textarea {...p} rows={3} className={TEXTAREA} autoComplete="off" spellCheck={false} placeholder="www.example.com" />}
      </FormField>
      <FormField form={form} name="baseUrl" label={t('site.settings.baseUrl')} hint={t('site.settings.baseUrlHint')}>
        {p => <input {...p} className={`${INPUT} font-mono`} autoComplete="off" spellCheck={false} placeholder="https://www.example.com" />}
      </FormField>
      <Switch label={t('site.settings.indexable')} checked={form.values.indexable} onChange={on => form.setValue('indexable', on)} />
      {form.submitError && <p role="alert" className="text-sm text-error break-words">{form.submitError}</p>}
      <SubmitButton form={form} labels={labels} requireDirty savingLabel={t('site.settings.saving')}>{t('site.settings.save')}</SubmitButton>
    </form>
  );
}

function AddressReadOnly({ site }: { site: Site }) {
  const { t } = useI18n();
  const rows: Array<[string, string]> = [
    [t('site.settings.pathPrefix'), site.pathPrefix || t('site.settings.root')],
    [t('site.settings.hosts'), site.hosts.join(', ') || t('site.settings.none')],
    [t('site.settings.baseUrl'), site.baseUrl || t('site.settings.none')],
  ];
  return (
    <div className="space-y-2">
      <p role="note" className="text-xs text-muted">{t('site.settings.addressReadOnly')}</p>
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="font-mono break-all">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function DangerZone({ site }: { site: Site }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <section aria-label={t('site.settings.danger')} className="border border-error/40 rounded-xl p-4 space-y-2">
      <h2 className="text-sm font-medium text-error">{t('site.settings.danger')}</h2>
      <p className="text-xs text-muted">{t('site.settings.dangerHint')}</p>
      <button type="button" className={`${BUTTON} text-error`} onClick={() => setOpen(true)}>{t('site.settings.deleteButton')}</button>
      {open && <DeleteDialog site={site} onClose={() => setOpen(false)} />}
    </section>
  );
}

function DeleteDialog({ site, onClose }: { site: Site; onClose: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify, navigate } = useConsole();
  const form = useForm({
    initial: { confirm: '' },
    validate: v => ({ confirm: v.confirm === site.name ? null : t('site.settings.deleteMismatch', { name: site.name }) }),
  });
  const remove = async () => {
    try {
      await deleteSite(api, site.id);
    } catch (err) {
      notify(errorText(err), 'error');
      throw err;
    }
    notify(t('site.settings.deleted', { name: site.name }), 'success');
    onClose();
    navigate('/');
  };
  return (
    <FormDialog onClose={onClose} title={t('site.settings.deleteTitle', { name: site.name })} form={form} onSubmit={remove} labels={{ confirm: t('site.settings.deleteConfirmLabel') }} submitLabel={t('site.settings.deleteSubmit')} cancelLabel={t('site.settings.deleteCancel')}>
      <p className="text-sm text-muted">{t('site.settings.deleteMessage')}</p>
      <FormField form={form} name="confirm" label={t('site.settings.deleteConfirmLabel')}>
        {p => <input {...p} className={INPUT} autoFocus autoComplete="off" spellCheck={false} />}
      </FormField>
    </FormDialog>
  );
}
