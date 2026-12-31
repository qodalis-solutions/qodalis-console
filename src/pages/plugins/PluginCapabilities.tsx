import type { ReactNode } from 'react';
import { useI18n, type MessageKey } from '../../i18n';

/** The capabilities a plugin can declare, a closed list: an id not in it is ignored. `warn`: what a person should weigh before installing. */
export const CAPABILITIES = {
  'site-blocks': { key: 'capabilities.site-blocks', short: 'capabilities.short.site-blocks', warn: false },
  'visitor-scripts': { key: 'capabilities.visitor-scripts', short: 'capabilities.short.visitor-scripts', warn: true },
  'public-routes': { key: 'capabilities.public-routes', short: 'capabilities.short.public-routes', warn: false },
  'outbound-http': { key: 'capabilities.outbound-http', short: 'capabilities.short.outbound-http', warn: true },
} as const satisfies Record<string, { key: MessageKey; short: MessageKey; warn: boolean }>;
export type CapabilityId = keyof typeof CAPABILITIES;

/** The known ids of a declaration, once each, in the order given (unknown ones dropped). */
export const knownCapabilities = (ids: readonly string[] | undefined): CapabilityId[] =>
  [...new Set((ids ?? []).filter((id): id is CapabilityId => Object.prototype.hasOwnProperty.call(CAPABILITIES, id)))];

/** The ids an update declares that the installed version did not. */
export const newCapabilities = (installed: readonly string[] | undefined, next: readonly string[] | undefined): CapabilityId[] => {
  const had = new Set(knownCapabilities(installed));
  return knownCapabilities(next).filter(id => !had.has(id));
};

const ICONS: Record<CapabilityId, ReactNode> = {
  'site-blocks': <path d="m12 3 9 5-9 5-9-5zM3 13l9 5 9-5" />,
  'visitor-scripts': <path d="m8 8-5 4 5 4M16 8l5 4-5 4M14 5l-4 14" />,
  'public-routes': <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></>,
  'outbound-http': <path d="M7 17 17 7M9 7h8v8" />,
};
const Icon = ({ id }: { id: CapabilityId }) => (
  <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">{ICONS[id]}</svg>
);

/** What a plugin does, before it is installed or updated: an icon and a sentence each, the two that touch visitors or other servers in the warning tone. */
export function CapabilityList({ ids, title, testId = 'plugin-capabilities' }: { ids: readonly string[] | undefined; title?: string; testId?: string }) {
  const { t } = useI18n();
  const known = knownCapabilities(ids);
  if (known.length === 0) return null;
  return (
    <section data-testid={testId} className="rounded-lg border border-border bg-control px-3 py-2 space-y-1">
      <h4 className="text-xs font-semibold text-heading">{title ?? t('capabilities.confirmTitle')}</h4>
      <ul className="space-y-1 text-xs">
        {known.map(id => (
          <li key={id} data-capability={id} className={`flex items-center gap-2 ${CAPABILITIES[id].warn ? 'text-warning' : 'text-text'}`}>
            <Icon id={id} />{t(CAPABILITIES[id].key)}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Chips on a plugin's card or details: an icon and a short label each (wrapping to more lines on a narrow card), the long sentence as the tooltip. */
export function CapabilityChips({ ids }: { ids: readonly string[] | undefined }) {
  const { t } = useI18n();
  const known = knownCapabilities(ids);
  if (known.length === 0) return null;
  return (
    <ul aria-label={t('capabilities.chipsLabel')} data-testid="capability-chips" className="flex flex-wrap gap-1.5">
      {known.map(id => (
        <li
          key={id}
          data-capability={id}
          title={t(CAPABILITIES[id].key)}
          className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-tight ${CAPABILITIES[id].warn ? 'border-warning/30 bg-warning/10 text-warning' : 'border-border bg-control text-muted'}`}
        >
          <Icon id={id} />{t(CAPABILITIES[id].short)}
        </li>
      ))}
    </ul>
  );
}
