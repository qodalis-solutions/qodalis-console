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
import { Icon } from './icons';
import { RadioCard } from './uiParts';
import StarterThumb from './StarterThumb';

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
        <Stepper steps={STEPS} current={step} />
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
            <legend className="mb-1 text-sm font-medium text-heading">{t('site.new.starter')}</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {STARTER_IDS.map(id => (
                <RadioCard
                  key={id}
                  name="starter"
                  checked={form.values.starter === id}
                  onChange={() => form.setValue('starter', id)}
                  title={t(`site.new.starter.${id}`)}
                  hint={t(`site.new.starter.${id}.hint`)}
                  preview={
                    <div className="relative">
                      <StarterThumb id={id} />
                      {form.values.starter === id && <span aria-hidden="true" className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-on-primary shadow"><Icon name="check" className="h-3 w-3" /></span>}
                    </div>
                  }
                />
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

/** The steps of the dialog as numbered dots with their names: done (a check), current (filled) and upcoming (outlined); the current one is read as "Step n of m". */
function Stepper({ steps, current }: { steps: readonly (typeof STEPS)[number][]; current: (typeof STEPS)[number] }) {
  const { t } = useI18n();
  const at = steps.indexOf(current);
  return (
    <div>
      <p className="sr-only" aria-live="polite">{t('site.new.stepOf', { n: at + 1, total: steps.length, name: t(`site.new.step.${current}` as never) })}</p>
      <ol aria-hidden="true" className="flex items-center">
        {steps.map((id, i) => {
          const done = i < at;
          const now = i === at;
          return (
            <li key={id} className={`flex items-center ${i < steps.length - 1 ? 'flex-1' : ''}`}>
              <span className="flex items-center gap-2">
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold ${done ? 'border-primary bg-primary text-on-primary' : now ? 'border-primary bg-primary/15 text-heading' : 'border-border text-subtle'}`}>
                  {done ? <Icon name="check" className="h-3.5 w-3.5" /> : i + 1}
                </span>
                <span className={`hidden text-xs sm:inline ${now ? 'font-medium text-heading' : done ? 'text-text' : 'text-subtle'}`}>{t(`site.new.step.${id}` as never)}</span>
              </span>
              {i < steps.length - 1 && <span className={`mx-3 h-0.5 flex-1 rounded ${done ? 'bg-primary' : 'bg-border'}`} />}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
