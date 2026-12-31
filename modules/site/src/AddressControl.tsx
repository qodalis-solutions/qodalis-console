import { useId } from 'react';
import { useI18n } from './i18n';
import { INPUT, LINK } from './ui';
import { asciiHost, readableHost, siteAddresses, type AddressValue, type Placement } from './addressView';
import type { AddressCheckState } from './useAddressCheck';
import { BUTTON } from './ui';
import { Icon } from './icons';
import { RadioCard } from './uiParts';
import { Badge } from '@qodalis/console-kit';

const origin = () => (typeof window === 'undefined' ? '' : window.location.origin);
/** The host and port of an address, without the scheme (`http://localhost:18047` → `localhost:18047`). */
const bare = (url: string) => url.replace(/^[a-z]+:\/\//i, '');

/** The path shown after the fixed prefix (`/blog` → `blog`). */
const shown = (prefix: string) => prefix.replace(/^\/+/, '');

/**
 * "Where should the site be served?": under a path of this server, at its root, or on its own domain(s), with the result and what the server says about it.
 * Controlled: the parent holds the value and the check (`useAddressCheck`). `saved` (the address as saved, for an existing site) makes the result addresses links
 * while the value is that one; before saving they are plain text.
 */
export default function AddressControl({ value, onChange, state, saved, publicAddress = '', disabled = false, idPrefix = 'address' }: {
  value: AddressValue;
  onChange: (next: AddressValue) => void;
  state: AddressCheckState;
  saved?: { pathPrefix: string; hosts: string[] } | null;
  /** The public address that is set (not the derived one): when it is on one of the domains it is the address shown; otherwise the domains are shown as they are. */
  publicAddress?: string;
  disabled?: boolean;
  idPrefix?: string;
}) {
  const { t } = useI18n();
  const group = useId();
  const host = origin();
  const set = (patch: Partial<AddressValue>) => onChange({ ...value, ...patch });
  const choose = (placement: Placement) => {
    if (placement === value.placement) return;
    // A path is needed for the choice "under a path" only: the others start without one (an own domain keeps what was typed)
    set({ placement, ...(placement === 'root' ? { pathPrefix: '' } : {}), ...(placement === 'domain' && value.hosts.length === 0 ? { hosts: [''] } : {}) });
  };
  const { local, check } = state;
  const prefixError = local.prefix ? t(local.prefix === 'required' ? 'site.address.problem.pathRequired' : `site.sites.error.prefix${local.prefix === 'format' ? 'Format' : local.prefix === 'segments' ? 'Segments' : 'Reserved'}`) : (() => {
    const error = check?.errors.find(e => e.field === 'pathPrefix' && e.code !== 'address_taken');
    return error ? (error.code === 'reserved_prefix' ? t('site.sites.error.prefixReserved') : error.message) : null;
  })();
  const taken = check?.addresses.find(a => a.state === 'taken');
  const takenError = taken ? t('site.address.taken', { name: taken.takenBy?.name ?? '' }) : check?.errors.some(e => e.code === 'address_taken') ? t('site.sites.error.addressTaken') : null;
  const hostsError = local.hostsList ? t(local.hostsList === 'required' ? 'site.address.problem.hostsRequired' : 'site.sites.error.hostsCount') : check?.errors.find(e => e.field === 'hosts')?.message ?? null;
  const isSaved = !!saved && saved.pathPrefix === (value.placement === 'root' ? '' : value.pathPrefix) && saved.hosts.join('\n') === (value.placement === 'domain' ? value.hosts.map(asciiHost).filter(Boolean).join('\n') : '');
  const hostName = bare(host) || 'localhost';
  const choices: Array<{ id: Placement; label: string; hint: string; note?: string }> = [
    { id: 'path', label: t('site.address.choice.path'), hint: t('site.address.choice.example', { example: `${hostName}/shop` }) },
    { id: 'root', label: t('site.address.choice.root'), hint: t('site.address.choice.example', { example: hostName }), note: t('site.address.rootNote') },
    { id: 'domain', label: t('site.address.choice.domain'), hint: t('site.address.choice.example', { example: 'www.example.com' }) },
  ];
  const prefixText = value.placement === 'domain' ? `${bare(asciiHost(value.hosts[0] ?? '')) || 'example.com'}/` : `${hostName}/`;
  const pathField = (optional: boolean) => {
    const id = `${idPrefix}-path`;
    return (
      <div className="space-y-1">
        <label htmlFor={id} className="block text-xs text-muted">{optional ? t('site.address.pathOptional') : t('site.address.path')}</label>
        <div className="flex items-stretch">
          <span title={prefixText} className="inline-flex min-w-0 max-w-[55%] shrink items-center overflow-hidden whitespace-nowrap rounded-l-lg border border-r-0 border-field-border bg-control px-2 font-mono text-sm text-muted">
            <span className="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap" style={{ direction: 'rtl' }}><bdi>{prefixText}</bdi></span>
          </span>
          <input
            id={id}
            value={shown(value.pathPrefix)}
            onChange={e => set({ pathPrefix: e.target.value.trim() ? `/${shown(e.target.value)}` : '' })}
            disabled={disabled}
            aria-invalid={!!prefixError}
            aria-describedby={prefixError ? `${id}-error` : undefined}
            className={`${INPUT} min-w-0 flex-1 font-mono rounded-l-none`}
            placeholder={t('site.address.pathPlaceholder')}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <p className="text-xs text-subtle">{t('site.address.pathHint')}</p>
        {prefixError && <p id={`${id}-error`} role="alert" className="text-xs text-error">{prefixError}</p>}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <fieldset className="space-y-2" disabled={disabled}>
        <legend className="mb-1 text-sm font-medium text-heading">{t('site.address.question')}</legend>
        <div className="grid gap-2">
          {choices.map(choice => (
            <RadioCard key={choice.id} name={`${group}-placement`} checked={value.placement === choice.id} onChange={() => choose(choice.id)} title={choice.label} hint={choice.hint} disabled={disabled}>
              {choice.note && value.placement === choice.id && <span className="mt-1 block text-xs text-muted">{choice.note}</span>}
            </RadioCard>
          ))}
        </div>
        {value.placement === 'root' && check?.notes?.includes('console_root_redirect') && <p role="note" className="text-xs text-muted">{t('site.address.consoleRootNote')}</p>}
      </fieldset>

      {(value.placement === 'path' || value.placement === 'domain') && pathField(value.placement === 'domain')}

      {value.placement === 'domain' && (
        <div className="space-y-2">
          <div className="text-xs text-muted" id={`${idPrefix}-hosts-label`}>{t('site.address.hosts')}</div>
          <ul aria-labelledby={`${idPrefix}-hosts-label`} className="space-y-2">
            {value.hosts.map((row, index) => {
              const problem = local.hosts[index];
              const id = `${idPrefix}-host-${index}`;
              return (
                <li key={index} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <input
                      id={id}
                      aria-label={t('site.address.host', { n: index + 1 })}
                      value={row}
                      onChange={e => set({ hosts: value.hosts.map((h, i) => (i === index ? e.target.value : h)) })}
                      onBlur={() => set({ hosts: value.hosts.map((h, i) => (i === index ? readableHost(asciiHost(h)) : h)) })}
                      disabled={disabled}
                      aria-invalid={!!problem}
                      aria-describedby={problem ? `${id}-error` : undefined}
                      className={`${INPUT} font-mono`}
                      placeholder={t('site.address.hostPlaceholder')}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <button type="button" className={BUTTON} disabled={disabled || value.hosts.length <= 1} aria-label={t('site.address.removeHost', { host: row || String(index + 1) })} onClick={() => set({ hosts: value.hosts.filter((_, i) => i !== index) })}>{t('site.address.remove')}</button>
                  </div>
                  {problem && <p id={`${id}-error`} role="alert" className="text-xs text-error">{t('site.sites.error.hostsFormat')}</p>}
                </li>
              );
            })}
          </ul>
          <button type="button" className={BUTTON} disabled={disabled || value.hosts.length >= 20} onClick={() => set({ hosts: [...value.hosts, ''] })}>{t('site.address.addHost')}</button>
          {hostsError && <p role="alert" className="text-xs text-error">{hostsError}</p>}
        </div>
      )}

      {takenError && <p role="alert" className="text-sm text-error">{takenError}</p>}

      <div role="status" aria-live="polite" className="space-y-2 rounded-xl border border-border bg-control p-4">
        <div className="text-xs text-muted">{t('site.address.result')}</div>
        {state.local.any ? (
          <div className="text-sm text-subtle">{t('site.address.resultIncomplete')}</div>
        ) : (
          <>
          <ul className="space-y-1.5">
            {(check?.addresses ?? previewAddresses(value, host).map(url => ({ url, host: '', state: null as null | string, takenBy: null as null | { name?: string } }))).map(a => {
              // On an own domain the scheme and the port are not known here: the public address stands for it when it is on that domain, else the domain is shown as it is
              const ownDomain = value.placement === 'domain';
              const hostOfUrl = bare(a.url).replace(/[/?#].*$/, '').replace(/:\d+$/, '');
              const publicHere = ownDomain && publicAddress !== '' && asciiHost(publicAddress) === asciiHost(hostOfUrl);
              const text = ownDomain ? (publicHere ? publicAddress.replace(/\/+$/, '') + '/' : bare(a.url)) : a.url;
              const checked = !state.pending && !state.failed && !!check;
              return (
                <li key={a.url} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {isSaved && (!ownDomain || publicHere) ? (
                    <a href={ownDomain ? text : a.url} target="_blank" rel="noopener noreferrer" className={`${LINK} inline-flex min-w-0 items-center gap-1.5 break-all font-mono text-base`}>{text}<Icon name="external" className="h-3.5 w-3.5" /></a>
                  ) : (
                    <span className="break-all font-mono text-base text-heading">{text}</span>
                  )}
                  {checked && a.state === 'served' && <Badge variant="success" dot>{t('site.address.badge.served')}</Badge>}
                  {checked && a.state === 'taken' && <span title={t('site.address.state.taken', { name: a.takenBy?.name ?? '' })}><Badge variant="error" dot>{t('site.address.badge.taken')}</Badge></span>}
                  {checked && a.state !== null && a.state !== 'served' && a.state !== 'taken' && <span title={t('site.address.state.hostNotAllowed')}><Badge variant="warning" dot>{t('site.address.badge.notAllowed')}</Badge></span>}
                </li>
              );
            })}
          </ul>
          {value.placement === 'domain' && !value.hosts.some(h => publicAddress !== '' && asciiHost(h) === asciiHost(publicAddress)) && <p data-testid="address-scheme-note" className="text-xs text-muted">{t('site.address.schemeNote')}</p>}
          </>
        )}
        {!state.local.any && check?.addresses.some(a => a.state !== 'served' && a.state !== 'taken') && <p className="text-xs text-warning">{t('site.address.state.hostNotAllowed')}</p>}
        {state.pending && !state.local.any && <div className="text-xs text-subtle">{t('site.address.checking')}</div>}
        {state.failed && <div className="text-xs text-warning">{t('site.address.checkFailed')}</div>}
      </div>
    </div>
  );
}

/** The addresses before the server answered: the same the server builds (own domains with https, else this server's origin). */
function previewAddresses(value: AddressValue, origin: string): string[] {
  const hosts = value.placement === 'domain' ? value.hosts.map(asciiHost).filter(Boolean) : [];
  const prefix = value.placement === 'root' ? '' : value.pathPrefix.replace(/\/+$/, '');
  return siteAddresses({ pathPrefix: prefix, hosts }, origin);
}
