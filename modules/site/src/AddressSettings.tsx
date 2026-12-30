import { useEffect, useState } from 'react';
import { FormField, SubmitButton, useApi, useConfirm, useConsole, useForm, useUnsavedChanges } from '@qodalis/console-kit';
import { isCode, updateSite, type Site } from './api';
import { hasField, useErrorText } from './errors';
import { useI18n, type MessageKey } from './i18n';
import AddressControl from './AddressControl';
import { addressBody, publicBase, sameAddress, siteAddresses, valueOf, type AddressValue } from './addressView';
import { addressChanges, validateBaseUrl } from './settingsView';
import { addressProblem, useAddressCheck } from './useAddressCheck';
import type { TabProps } from './SitePanel';
import { BUTTON, CARD, INPUT, LINK } from './ui';

type AddressForm = {
  address: AddressValue;
  /** The public address the person typed; '' = derived. */
  baseUrl: string;
  /** What stops a save, set from the check (`''`: nothing). */
  problem: string;
};

const origin = () => (typeof window === 'undefined' ? '' : window.location.origin);

/** Settings → Address: where the site is served (the guided control with its check), and under Advanced the public address. */
export default function AddressSettings({ site, can, reloadSite }: TabProps) {
  const { t } = useI18n();
  const [saved, setSaved] = useState<Site>(site);
  useEffect(() => setSaved(site), [site]);
  return (
    <section aria-label={t('site.nav.address')} className={`${CARD} p-4 space-y-3 max-w-3xl`}>
      <header>
        <h2 className="text-sm font-medium text-heading">{t('site.nav.address')}</h2>
        <p className="text-xs text-muted">{t('site.settings.addressHint')}</p>
      </header>
      {can.admin ? <AddressEditor site={saved} onSaved={next => { setSaved(next); reloadSite(); }} /> : <AddressReadOnly site={saved} />}
    </section>
  );
}

function AddressEditor({ site, onSaved }: { site: Site; onSaved: (site: Site) => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const [changingPublic, setChangingPublic] = useState(site.baseUrl !== '');
  const initial = (s: Site): AddressForm => ({ address: valueOf(s), baseUrl: s.baseUrl, problem: '' });
  const form = useForm<AddressForm>({
    initial: initial(site),
    rules: {
      baseUrl: [v => (validateBaseUrl(v.trim()) ? t(`site.settings.problem.${validateBaseUrl(v.trim())}` as MessageKey) : null)],
      problem: [v => (v ? t(`site.address.stops.${v.startsWith('server:') ? 'server' : v}` as MessageKey) : null)],
    },
  });
  const state = useAddressCheck(form.values.address, site.id);
  const problem = addressProblem(state);
  useEffect(() => {
    if (form.values.problem !== problem) form.setValue('problem', problem);
    // `form.setValue` is stable for a given form
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem]);
  useUnsavedChanges(form.dirty);
  const next = addressBody(form.values.address);
  const current = { pathPrefix: site.pathPrefix, hosts: site.hosts };
  const moving = !sameAddress(next, current);
  const labels = { address: t('site.nav.address'), baseUrl: t('site.settings.baseUrl'), problem: t('site.nav.address') };

  const save = async (values: AddressForm) => {
    const changes = addressChanges(site, addressBody(values.address), changingPublic ? values.baseUrl : '');
    if (Object.keys(changes).length === 0) return;
    if ('pathPrefix' in changes || 'hosts' in changes) {
      const was = siteAddresses(site, origin());
      const will = siteAddresses({ ...site, ...addressBody(values.address) }, origin());
      const ok = await confirm({
        title: t('site.address.confirm.title'),
        message: (
          <div className="space-y-2 text-sm">
            <p>{t('site.address.confirm.from')}</p>
            <ul className="font-mono break-all">{was.map(u => <li key={u}>{u}</li>)}</ul>
            <p>{t('site.address.confirm.to')}</p>
            <ul className="font-mono break-all">{will.map(u => <li key={u}>{u}</li>)}</ul>
            <p>{t('site.address.confirm.breaks')}</p>
            <p>{t('site.address.confirm.now')}</p>
          </div>
        ),
        confirmLabel: t('site.address.confirm.submit'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    try {
      const updated = await updateSite(api, site.id, changes);
      form.reset(initial(updated));
      setChangingPublic(updated.baseUrl !== '');
      notify(t('site.settings.saved'), 'success');
      onSaved(updated);
    } catch (err) {
      if (isCode(err, 'address_taken')) {
        form.setSubmitError(t('site.sites.error.addressTaken'));
        return;
      }
      if (hasField(err)) throw err;
      return void form.setSubmitError(errorText(err));
    }
  };

  const derived = publicBase({ ...site, baseUrl: '', ...addressBody(form.values.address) }, origin());
  return (
    <form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate className="space-y-4">
      <AddressControl value={form.values.address} onChange={address => form.setValue('address', address)} state={state} saved={current} />
      {moving && site.activeVersionId !== null && <p role="note" className="text-xs text-warning">{t('site.address.movingNote')}</p>}
      <details open={changingPublic} className="rounded-lg border border-border p-3">
        <summary className="cursor-pointer text-sm text-text rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{t('site.settings.advanced')}</summary>
        <div className="mt-3 space-y-2">
          <div className="text-xs text-muted">{t('site.settings.baseUrl')}</div>
          {changingPublic ? (
            <>
              <FormField form={form} name="baseUrl" label={t('site.settings.baseUrl')} hint={t('site.settings.baseUrlHint')}>
                {p => <input {...p} className={`${INPUT} font-mono`} autoComplete="off" spellCheck={false} placeholder="https://www.example.com" />}
              </FormField>
              <button type="button" className={`${LINK} text-xs`} onClick={() => { form.setValue('baseUrl', ''); setChangingPublic(false); }}>{t('site.address.useDerived')}</button>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm break-all" data-testid="derived-address">{derived}</span>
                <button type="button" className={BUTTON} onClick={() => setChangingPublic(true)}>{t('site.address.change')}</button>
              </div>
              <p className="text-xs text-muted">{t('site.address.derivedHint')}</p>
            </>
          )}
        </div>
      </details>
      {form.submitError && <p role="alert" className="text-sm text-error break-words">{form.submitError}</p>}
      <SubmitButton form={form} labels={labels} requireDirty savingLabel={t('site.settings.saving')}>{t('site.settings.save')}</SubmitButton>
      {dialog}
    </form>
  );
}

function AddressReadOnly({ site }: { site: Site }) {
  const { t } = useI18n();
  const rows: Array<[string, string]> = [
    [t('site.address.result'), siteAddresses(site, origin()).join(', ')],
    [t('site.settings.baseUrl'), publicBase(site, origin())],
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
