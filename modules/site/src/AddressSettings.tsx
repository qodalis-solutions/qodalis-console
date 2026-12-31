import { useEffect, useState } from 'react';
import { useSyncedState } from './hooks';
import { FormField, Spinner, Switch, useApi, useConfirm, useConsole, useForm, useUnsavedChanges } from '@qodalis/console-kit';
import { errorBody, getSite, isCode, updateSite, type Site, type SiteInfo } from './api';
import { publishSite, type PublishStep } from './publish';
import { hasField, useErrorText } from './errors';
import { useI18n, type MessageKey } from './i18n';
import AddressControl from './AddressControl';
import { addressBody, publicBase, publicOffDomain, suggestedPublic, sameAddress, siteAddresses, valueOf, type AddressValue } from './addressView';
import { addressChanges, validateBaseUrl } from './settingsView';
import { addressProblem, useAddressCheck } from './useAddressCheck';
import { Screen, Section } from './layout';
import ShareConsoleWarning from './ShareConsoleWarning';
import type { TabProps } from './SitePanel';
import { BUTTON, INPUT, LINK } from './ui';
import { Collapsible, SaveBar } from './uiParts';

type AddressForm = {
  address: AddressValue;
  /** The public address the person typed; '' = derived. */
  baseUrl: string;
  /** What stops a save, set from the check (`''`: nothing). */
  problem: string;
  /** Keep the Console off the site's own addresses (needs a host of its own). */
  isolateHost: boolean;
};

const origin = () => (typeof window === 'undefined' ? '' : window.location.origin);

/** Settings → Address: where the site is served (the guided control with its check), and under Advanced the public address. */
export default function AddressSettings({ site, info, can, reloadSite }: TabProps) {
  const { t } = useI18n();
  const [saved, setSaved] = useSyncedState<Site>(site);
  return (
    <Screen width="form">
    <Section title={t('site.nav.address')} description={t('site.settings.addressHint')} settings>
      {can.admin ? <AddressEditor site={saved} info={info} canPublish={can.publish} onSaved={(next, reload) => { setSaved(next); if (reload) reloadSite(); }} /> : <><ShareConsoleWarning site={saved} className="mb-3">{null}</ShareConsoleWarning><AddressReadOnly site={saved} /></>}
    </Section>
    </Screen>
  );
}

function AddressEditor({ site, info, canPublish, onSaved }: { site: Site; info: SiteInfo; canPublish: boolean; onSaved: (site: Site, reload: boolean) => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const api = useApi();
  const { notify } = useConsole();
  const { confirm, dialog } = useConfirm();
  const [changingPublic, setChangingPublic] = useState(site.baseUrl !== '');
  const [advancedOpen, setAdvancedOpen] = useState(site.baseUrl !== '');
  /** A server that cannot render keeps the old version after a move: the Console builds the site again; `step` while it works, `failed` with its text when it did not work. */
  const [rebuild, setRebuild] = useState<{ step: PublishStep | 'working' | null; failed: string | null }>({ step: null, failed: null });
  const initial = (s: Site): AddressForm => ({ address: valueOf(s), baseUrl: s.baseUrl, problem: '', isolateHost: s.isolateHost === true });
  const form = useForm<AddressForm>({
    initial: initial(site),
    rules: {
      baseUrl: [v => (validateBaseUrl(v.trim()) ? t(`site.settings.problem.${validateBaseUrl(v.trim())}` as MessageKey) : null)],
      problem: [v => (v ? t(`site.address.stops.${v.startsWith('server:') ? 'server' : v}` as MessageKey) : null)],
    },
  });
  const state = useAddressCheck(form.values.address, site.id);
  // Moving a live site on a server that cannot render needs the Console to build it again, and uploading that build needs site:publish: without it the move would leave the old pages linked at the old address
  const moveBlocked = info.render === 'client' && site.activeVersionId !== null && !canPublish;
  const problem = addressProblem(state);
  const next = addressBody(form.values.address);
  const current = { pathPrefix: site.pathPrefix, hosts: site.hosts };
  const moving = !sameAddress(next, current);
  const blocked = moving && moveBlocked;
  useEffect(() => {
    const stop = problem || (blocked ? 'needsPublish' : '');
    if (form.values.problem !== stop) form.setValue('problem', stop);
    // `form.setValue` is stable for a given form
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem, blocked]);
  useUnsavedChanges(form.dirty);
  const labels = { address: t('site.nav.address'), baseUrl: t('site.settings.baseUrl'), problem: t('site.nav.address') };

  /** The save of a server that cannot render: build the site here and upload it, so the new address works. */
  const rebuildHere = async () => {
    setRebuild({ step: 'working', failed: null });
    try {
      await publishSite(api, info, site.id, { publish: [], unpublish: [], note: t('site.address.rebuildNote') }, { onStep: step => setRebuild({ step, failed: null }) });
      setRebuild({ step: null, failed: null });
      notify(t('site.address.rebuilt'), 'success');
      onSaved(await getSite(api, site.id), true);
    } catch (err) {
      setRebuild({ step: null, failed: errorText(err) });
    }
  };

  const save = async (values: AddressForm) => {
    // a site without a host of its own cannot keep the Console off it: the switch is off then
    const isolate = addressBody(values.address).hosts.length > 0 && values.isolateHost;
    const body = addressBody(values.address);
    // Changing the domains while the stored public address is on none of them: offered in this same save (the confirmation says so), not left for later
    const stored = changingPublic ? values.baseUrl.trim() : site.baseUrl;
    const fixPublic = 'hosts' in addressChanges(site, body, stored, undefined) && publicOffDomain(stored, body.hosts);
    const fixTo = suggestedPublic(body.hosts, body.pathPrefix, origin());
    const changes = addressChanges(site, body, fixPublic ? fixTo : changingPublic ? values.baseUrl : '', isolate);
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
            {fixPublic && <p data-testid="confirm-public-too" className="text-warning">{t('site.address.confirm.publicToo', { address: fixTo, old: stored })}</p>}
            <p>{t('site.address.confirm.breaks')}</p>
            <p>{t('site.address.confirm.now')}</p>
            {site.activeVersionId !== null && <p>{t('site.address.confirm.rebuild')}</p>}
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
      if (updated.rebuilt) notify(t('site.address.rebuilt'), 'success');
      else notify(t('site.settings.saved'), 'success');
      // The page is reloaded once the site is rebuilt (the form must stay to show a failure and its Retry)
      onSaved(updated, !updated.rebuildNeeded);
      if (updated.rebuildNeeded) await rebuildHere();
    } catch (err) {
      if (isCode(err, 'would_lock_out', 409)) return void form.setSubmitError(t('site.address.isolate.lockout'));
      if (isCode(err, 'address_taken')) {
        form.setSubmitError(t('site.sites.error.addressTaken'));
        return;
      }
      if (errorBody(err)?.field === 'isolateHost') return void form.setSubmitError(t('site.address.isolate.noHost'));
      if (hasField(err)) throw err;
      return void form.setSubmitError(errorText(err));
    }
  };

  const hasHost = next.hosts.length > 0;
  const publicTyped = changingPublic ? form.values.baseUrl.trim() : '';
  const offDomain = publicOffDomain(publicTyped, next.hosts);
  const suggestion = suggestedPublic(next.hosts, next.pathPrefix, origin());
  const derived = publicBase({ ...site, baseUrl: '', ...addressBody(form.values.address) }, origin());
  return (
    <form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate className="space-y-4">
      <ShareConsoleWarning site={site}>{<> {hasHost ? t('site.address.isolate.turnOn') : t('site.address.isolate.needDomain')}</>}</ShareConsoleWarning>
      <AddressControl value={form.values.address} onChange={address => form.setValue('address', address)} state={state} saved={current} publicAddress={changingPublic ? form.values.baseUrl.trim() : ''} />
      {moving && site.activeVersionId !== null && <p role="note" className="text-xs text-warning">{t('site.address.movingNote')}</p>}
      {blocked && <p role="alert" data-testid="move-needs-publish" className="text-sm text-error">{t('site.address.stops.needsPublish')}</p>}
      <div className="space-y-1">
        <Switch
          label={t('site.address.isolate.label')}
          checked={hasHost && form.values.isolateHost}
          disabled={!hasHost}
          title={hasHost ? undefined : t('site.address.isolate.noHost')}
          onChange={on => form.setValue('isolateHost', on)}
        />
        <p className="pl-11 text-xs text-muted">{hasHost ? t('site.address.isolate.hint') : t('site.address.isolate.noHost')}</p>
      </div>
      <Collapsible title={t('site.settings.advanced')} open={advancedOpen} onToggle={setAdvancedOpen}>
        <div className="space-y-2">
          {!changingPublic && <div className="text-xs text-muted">{t('site.settings.baseUrl')}</div>}
          {changingPublic ? (
            <>
              <FormField form={form} name="baseUrl" label={t('site.settings.baseUrl')} hint={t('site.settings.baseUrlHint')}>
                {p => <input {...p} className={`${INPUT} font-mono`} autoComplete="off" spellCheck={false} placeholder="https://www.example.com" />}
              </FormField>
              {offDomain && (
                <div role="note" data-testid="public-off-domain" className="flex flex-wrap items-center gap-2 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">
                  <span className="min-w-0">{t('site.address.publicOff')}</span>
                  <button type="button" className={BUTTON} onClick={() => form.setValue('baseUrl', suggestion)}>{t('site.address.publicUse', { address: suggestion })}</button>
                </div>
              )}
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
      </Collapsible>
      {form.submitError && <p role="alert" className="text-sm text-error break-words">{form.submitError}</p>}
      {rebuild.step && (
        <p role="status" className="flex items-center gap-2 text-sm font-medium text-heading">
          <Spinner size={14} />
          <span>{rebuild.step === 'working' ? t('site.publish.working') : t(`site.publish.step.${rebuild.step}`)}</span>
        </p>
      )}
      {rebuild.failed && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-error">
          <span className="break-words">{t('site.address.rebuildFailed', { reason: rebuild.failed })}</span>
          <button type="button" className={BUTTON} onClick={() => void rebuildHere()}>{t('site.address.rebuildRetry')}</button>
        </div>
      )}
      <SaveBar form={form} labels={labels} saveLabel={t('site.settings.save')} savingLabel={t('site.settings.saving')} />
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
