import { useEffect, useMemo, useState } from 'react';
import { FormField, Modal, SelectField, SubmitButton, custom, maxLength, required, useApi, useForm } from '@qodalis/console-kit';
import type { Site } from './api';
import AddressControl from './AddressControl';
import { addressBody, type AddressValue } from './addressView';
import { createFromStarter, StarterError, type StarterStep } from './createFromStarter';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { CONSOLE_LANGUAGES, OTHER_LANGUAGES, languageLabel } from './settingsView';
import { validLanguage } from './sitesView';
import { STARTER_IDS, type StarterId } from './starters';
import { addressProblem, useAddressCheck } from './useAddressCheck';
import { BUTTON, INPUT, PRIMARY_BUTTON } from './ui';

type NewSite = {
  name: string;
  language: string;
  address: AddressValue;
  starter: StarterId;
  /** What stops the next step (`''`: nothing), from the address check. */
  problem: string;
};

const STEPS = ['name', 'address', 'starter', 'summary'] as const;

/** A path for a name: lower case letters, digits and hyphens (`My Docs!` → `my-docs`). */
export const slugOf = (name: string): string =>
  name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63).replace(/-+$/, '');

/**
 * "New site": a guided dialog in four screens: the name and language, where the site is served (the same control as Settings → Address, with its check), what to start from
 * (Blank, Landing page, Business, Blog) and a summary. On create the starter's pages are made. When a step of the starter fails after the site was created, the dialog says what
 * was made and offers to open the site.
 */
export default function NewSiteDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (site: Site) => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const [step, setStep] = useState<(typeof STEPS)[number]>('name');
  const [progress, setProgress] = useState<StarterStep | null>(null);
  const [partial, setPartial] = useState<StarterError | null>(null);
  const form = useForm<NewSite>({
    initial: { name: '', language: 'en', address: { placement: 'path', pathPrefix: '', hosts: [''] }, starter: 'landing', problem: '' },
    rules: {
      name: [required(), maxLength(200)],
      language: [required(), custom<string, NewSite>(value => (validLanguage(value) ? null : t('site.sites.error.language')))],
      problem: [v => (v ? t(`site.address.stops.${v.startsWith('server:') ? 'server' : v}` as never) : null)],
    },
  });
  const onAddress = step !== 'name';
  const state = useAddressCheck(form.values.address, undefined, onAddress);
  const problem = onAddress ? addressProblem(state) : '';
  useEffect(() => {
    if (form.values.problem !== problem) form.setValue('problem', problem);
    // `form.setValue` is stable for a given form
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem]);
  const languages = useMemo(() => [...CONSOLE_LANGUAGES, ...OTHER_LANGUAGES].map(code => ({ value: code, label: languageLabel(code) })), []);
  const labels = { name: t('site.sites.create.name'), language: t('site.sites.create.language'), problem: t('site.sites.create.address'), address: t('site.sites.create.address'), starter: t('site.new.starter') };
  const body = addressBody(form.values.address);

  const goNext = () => {
    // Entering the address step proposes a path made of the name, once
    if (step === 'name' && form.values.address.placement === 'path' && form.values.address.pathPrefix === '') form.setValue('address', { ...form.values.address, pathPrefix: slugOf(form.values.name) ? `/${slugOf(form.values.name)}` : '' });
    setStep(STEPS[STEPS.indexOf(step) + 1]);
  };

  const create = async (values: NewSite) => {
    try {
      const site = await createFromStarter(api, { name: values.name.trim(), language: values.language.trim(), ...addressBody(values.address) }, values.starter, setProgress);
      onCreated(site);
    } catch (err) {
      if (err instanceof StarterError) {
        setPartial(err);
        return;
      }
      form.setSubmitError(errorText(err));
      setProgress(null);
    }
  };

  const last = step === 'summary';
  const back = step !== 'name' && !partial;

  if (partial) {
    return (
      <Modal open onClose={() => onCreated(partial.site)} title={t('site.new.partial.title', { name: partial.site.name })} actions={<button type="button" className={PRIMARY_BUTTON} onClick={() => onCreated(partial.site)}>{t('site.new.partial.open')}</button>}>
        <div className="space-y-2 text-sm">
          <p role="alert" className="text-error break-words">{t('site.new.partial.failed', { step: t(`site.new.step.${partial.failedStep}` as never), reason: errorText(partial.reason) })}</p>
          <p>{t('site.new.partial.created', { list: [t('site.new.partial.site'), ...partial.done.map(d => (d.startsWith('page:') ? t('site.new.partial.page', { slug: d.slice(5) }) : t(`site.new.step.${d}` as never)))].join(', ') })}</p>
          <p className="text-muted">{t('site.new.partial.usable')}</p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={t('site.sites.create.title')}
      description={t('site.new.stepOf', { n: STEPS.indexOf(step) + 1, total: STEPS.length, name: t(`site.new.step.${step}` as never) })}
      actions={
        <>
          {back && <button type="button" className={BUTTON} onClick={() => setStep(STEPS[STEPS.indexOf(step) - 1])}>{t('site.new.back')}</button>}
          <button type="button" className={BUTTON} onClick={onClose}>{t('site.settings.deleteCancel')}</button>
          {last ? (
            <SubmitButton form={form} labels={labels} savingLabel={progress ? t(`site.new.creating.${progress}` as never) : t('site.new.creating.site')}>{t('site.sites.create.submit')}</SubmitButton>
          ) : (
            <button type="button" className={PRIMARY_BUTTON} disabled={(step === 'name' && (!form.valid || form.values.name.trim() === '')) || (step === 'address' && (!!form.errors.problem || !!problem))} onClick={goNext}>{t('site.new.next')}</button>
          )}
        </>
      }
    >
      <form id={form.formId} onSubmit={form.handleSubmit(values => (last ? create(values) : form.valid && !problem && goNext()))} noValidate className="space-y-4">
        {step === 'name' && (
          <>
            <FormField form={form} name="name" label={labels.name} hint={t('site.sites.create.nameHint')} required>
              {p => <input {...p} className={INPUT} autoFocus autoComplete="off" onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (form.valid && form.values.name.trim()) goNext(); } }} />}
            </FormField>
            <SelectField form={form} name="language" label={labels.language} hint={t('site.sites.create.languageHint')} required options={languages} searchable />
          </>
        )}
        {step === 'address' && <AddressControl value={form.values.address} onChange={address => form.setValue('address', address)} state={state} idPrefix="new" />}
        {step === 'starter' && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-heading mb-1">{t('site.new.starter')}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {STARTER_IDS.map(id => (
                <label key={id} className={`flex gap-2 rounded-lg border p-3 cursor-pointer text-sm ${form.values.starter === id ? 'border-primary bg-control' : 'border-border hover:bg-control-hover'}`}>
                  <input type="radio" name="starter" value={id} checked={form.values.starter === id} onChange={() => form.setValue('starter', id)} className="mt-1 accent-primary" />
                  <span>
                    <span className="block font-medium text-heading">{t(`site.new.starter.${id}`)}</span>
                    <span className="block text-xs text-muted">{t(`site.new.starter.${id}.hint`)}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {step === 'summary' && (
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]" aria-label={t('site.new.step.summary')}>
            <dt className="text-xs text-muted">{labels.name}</dt>
            <dd className="break-words">{form.values.name.trim()}</dd>
            <dt className="text-xs text-muted">{labels.language}</dt>
            <dd>{languageLabel(form.values.language)}</dd>
            <dt className="text-xs text-muted">{t('site.address.result')}</dt>
            <dd className="font-mono break-all">{(state.check?.addresses.map(a => a.url) ?? []).join(', ') || `${body.hosts.join(', ')}${body.pathPrefix}` || '/'}</dd>
            <dt className="text-xs text-muted">{labels.starter}</dt>
            <dd>{t(`site.new.starter.${form.values.starter}`)}</dd>
          </dl>
        )}
        {form.submitError && <p role="alert" className="text-xs text-error break-words">{form.submitError}</p>}
      </form>
    </Modal>
  );
}
