import { useState } from 'react';
import { Badge, useApi, useConfirm, useConsole } from '@qodalis/console-kit';
import { setMaintenance } from './api';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { SectionHeader } from './layout';
import type { TabProps } from './SitePanel';
import { BUTTON, CARD, PRIMARY_BUTTON, TEXTAREA } from './ui';

export const MAX_MAINTENANCE_MESSAGE = 300;

/**
 * Settings → General → Maintenance mode: while it is on every address of THIS site answers 503 with a short page and the message (the rest of the server is untouched; the server-wide maintenance is on
 * the Error pages screen of the Console). Turning it on asks first. Needs `site:admin`; without it the state is shown, read-only.
 */
export default function MaintenanceSettings({ site, can, reloadSite }: Pick<TabProps, 'site' | 'can' | 'reloadSite'>) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const errorText = useErrorText();
  const { confirm, dialog } = useConfirm();
  const on = !!site.maintenance;
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const message = draft ?? site.maintenance?.message ?? '';
  const tooLong = [...message].length > MAX_MAINTENANCE_MESSAGE;
  const editable = can.admin;

  const send = async (next: boolean) => {
    setBusy(true);
    try {
      await setMaintenance(api, site.id, { on: next, message: next ? message.trim() : '' });
      notify(next ? t('site.maintenance.turnedOn') : t('site.maintenance.turnedOff'), 'success');
      setDraft(null);
      reloadSite();
    } catch (err) {
      notify(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  };
  const turnOn = () =>
    void confirm({
      title: t('site.maintenance.confirmTitle'),
      message: t('site.maintenance.confirmMessage', { name: site.name }),
      confirmLabel: t('site.maintenance.turnOn'),
      tone: 'danger',
      onConfirm: () => send(true),
    });

  return (
    <section aria-label={t('site.maintenance.title')} className={`${CARD} space-y-3 p-5`} data-testid="maintenance">
      <div className="flex flex-wrap items-center gap-2">
        <SectionHeader title={t('site.maintenance.title')} description={t('site.maintenance.hint')} />
        {on && <Badge variant="warning" dot>{t('site.maintenance.chip')}</Badge>}
      </div>
      {!editable && <p role="note" className="text-xs text-muted">{t('site.maintenance.readOnly')}</p>}
      <div className="space-y-1 text-xs">
        <label htmlFor={`maintenance-${site.id}`} className="block text-muted">{t('site.maintenance.message')}</label>
        <textarea id={`maintenance-${site.id}`} className={`${TEXTAREA.replace('font-mono', '')}`} rows={3} value={message} disabled={!editable || busy} aria-invalid={tooLong} onChange={e => setDraft(e.target.value)} placeholder={t('site.maintenance.placeholder')} />
        <p className={tooLong ? 'text-error' : 'text-subtle'}>{tooLong ? t('site.maintenance.tooLong', { max: MAX_MAINTENANCE_MESSAGE }) : t('site.maintenance.count', { count: [...message].length, max: MAX_MAINTENANCE_MESSAGE })}</p>
      </div>
      {editable && (
        <div className="flex flex-wrap gap-2">
          {on ? (
            <>
              <button type="button" className={PRIMARY_BUTTON} disabled={busy || tooLong || draft === null} onClick={() => void send(true)}>{t('site.maintenance.saveMessage')}</button>
              <button type="button" className={BUTTON} disabled={busy} onClick={() => void send(false)}>{t('site.maintenance.turnOff')}</button>
            </>
          ) : (
            <button type="button" className={PRIMARY_BUTTON} disabled={busy || tooLong} onClick={turnOn}>{t('site.maintenance.turnOn')}</button>
          )}
        </div>
      )}
      {dialog}
    </section>
  );
}

/** "Visitors see a maintenance page": the strip on the Overview while the site is in maintenance, with the way to turn it off. */
export function MaintenanceBanner({ site, can, open }: Pick<TabProps, 'site' | 'can' | 'open'>) {
  const { t } = useI18n();
  if (!site.maintenance) return null;
  return (
    <div role="status" data-testid="maintenance-banner" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
      <div className="min-w-0">
        <p className="font-medium text-warning">{t('site.maintenance.banner')}</p>
        {site.maintenance.message && <p className="mt-0.5 break-words text-xs text-muted">{site.maintenance.message}</p>}
      </div>
      <button type="button" className={BUTTON} onClick={() => open('general')}>{can.admin ? t('site.maintenance.manage') : t('site.maintenance.view')}</button>
    </div>
  );
}
