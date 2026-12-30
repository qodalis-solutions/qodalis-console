import { useId } from 'react';
import { useI18n } from './i18n';
import { INPUT, LINK } from './ui';
import { asciiHost, readableHost, siteAddresses, type AddressValue, type Placement } from './addressView';
import type { AddressCheckState } from './useAddressCheck';
import { BUTTON } from './ui';

const origin = () => (typeof window === 'undefined' ? '' : window.location.origin);

/** The path shown after the fixed prefix (`/blog` → `blog`). */
const shown = (prefix: string) => prefix.replace(/^\/+/, '');

/**
 * "Where should the site be served?": under a path of this server, at its root, or on its own domain(s), with the result and what the server says about it.
 * Controlled: the parent holds the value and the check (`useAddressCheck`). `saved` (the address as saved, for an existing site) makes the result addresses links
 * while the value is that one; before saving they are plain text.
 */
export default function AddressControl({ value, onChange, state, saved, disabled = false, idPrefix = 'address' }: {
  value: AddressValue;
  onChange: (next: AddressValue) => void;
  state: AddressCheckState;
  saved?: { pathPrefix: string; hosts: string[] } | null;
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
  const choices: Array<{ id: Placement; label: string; note?: string }> = [
    { id: 'path', label: t('site.address.choice.path') },
    { id: 'root', label: t('site.address.choice.root'), note: t('site.address.rootNote') },
    { id: 'domain', label: t('site.address.choice.domain') },
  ];
  const pathField = (optional: boolean) => {
    const id = `${idPrefix}-path`;
    return (
      <div className="space-y-1">
        <label htmlFor={id} className="block text-xs text-muted">{optional ? t('site.address.pathOptional') : t('site.address.path')}</label>
        <div className="flex items-stretch">
          <span className="inline-flex items-center px-2 text-sm font-mono text-muted bg-control border border-r-0 border-field-border rounded-l-lg break-all">{value.placement === 'domain' ? 'https://…/' : `${host}/`}</span>
          <input
            id={id}
            value={shown(value.pathPrefix)}
            onChange={e => set({ pathPrefix: e.target.value.trim() ? `/${shown(e.target.value)}` : '' })}
            disabled={disabled}
            aria-invalid={!!prefixError}
            aria-describedby={prefixError ? `${id}-error` : undefined}
            className={`${INPUT} font-mono rounded-l-none`}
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
        <legend className="text-sm font-medium text-heading mb-1">{t('site.address.question')}</legend>
        {choices.map(choice => (
          <label key={choice.id} className="flex items-start gap-2 text-sm text-text cursor-pointer">
            <input type="radio" name={`${group}-placement`} checked={value.placement === choice.id} onChange={() => choose(choice.id)} className="mt-1 accent-primary" />
            <span>
              {choice.label}
              {choice.note && value.placement === choice.id && <span className="block text-xs text-muted">{choice.note}</span>}
            </span>
          </label>
        ))}
      </fieldset>

      {(value.placement === 'path' || value.placement === 'domain') && pathField(value.placement === 'domain')}

      {value.placement === 'domain' && (
        <div className="space-y-2">
          <div className="text-xs text-muted" id={`${idPrefix}-hosts-label`}>{t('site.address.hosts')}</div>
          <ul aria-labelledby={`${idPrefix}-hosts-label`} className="space-y-2">
            {value.hosts.map((row, index) => {
              const problem = local.hosts[index];
              const id = `${idPrefix}-host-${index}`;
              const status = check?.addresses.find(a => asciiHost(row) === a.host);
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
                      aria-describedby={problem ? `${id}-error` : status ? `${id}-state` : undefined}
                      className={`${INPUT} font-mono`}
                      placeholder={t('site.address.hostPlaceholder')}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <button type="button" className={BUTTON} disabled={disabled || value.hosts.length <= 1} aria-label={t('site.address.removeHost', { host: row || String(index + 1) })} onClick={() => set({ hosts: value.hosts.filter((_, i) => i !== index) })}>{t('site.address.remove')}</button>
                  </div>
                  {problem && <p id={`${id}-error`} role="alert" className="text-xs text-error">{t('site.sites.error.hostsFormat')}</p>}
                  {!problem && status && (
                    <p id={`${id}-state`} className={`text-xs ${status.state === 'served' ? 'text-success' : 'text-warning'}`}>
                      {status.state === 'served' ? t('site.address.state.served') : status.state === 'taken' ? t('site.address.state.taken', { name: status.takenBy?.name ?? '' }) : t('site.address.state.hostNotAllowed')}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          <button type="button" className={BUTTON} disabled={disabled || value.hosts.length >= 20} onClick={() => set({ hosts: [...value.hosts, ''] })}>{t('site.address.addHost')}</button>
          {hostsError && <p role="alert" className="text-xs text-error">{hostsError}</p>}
        </div>
      )}

      {takenError && <p role="alert" className="text-sm text-error">{takenError}</p>}

      <div role="status" aria-live="polite" className="rounded-lg border border-border bg-control/40 p-3 space-y-1">
        <div className="text-xs text-muted">{t('site.address.result')}</div>
        {state.local.any ? (
          <div className="text-sm text-subtle">{t('site.address.resultIncomplete')}</div>
        ) : (
          <ul className="space-y-0.5">
            {(check?.addresses.map(a => a.url) ?? previewAddresses(value, host)).map(url => (
              <li key={url} className="text-sm font-mono break-all">
                {isSaved ? <a href={url} target="_blank" rel="noopener noreferrer" className={LINK}>{url}</a> : <span>{url}</span>}
              </li>
            ))}
          </ul>
        )}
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
