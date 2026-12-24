import type { ReactNode } from 'react';
import { useI18n } from '../i18n';
import AppLogo from './AppLogo';
import { useAppName } from '../hooks/useAppName';

/**
 * The page of every full-page sign-in step: themed backdrop, the card and its header (logo, app name,
 * subtitle). `subtitle` defaults to the sign-in one; `null` leaves it out. `wide` is the 28rem card.
 */
export default function AuthShell({ children, subtitle, wide }: { children: ReactNode; subtitle?: string | null; wide?: boolean }) {
  const { t } = useI18n();
  const appName = useAppName();
  const sub = subtitle === undefined ? t('login.subtitle') : subtitle;
  return (
    <div className="qcli-auth">
      <div className={`qcli-auth-card${wide ? ' qcli-auth-card--wide' : ''}`}>
        <div className="flex items-center gap-3 mb-6 sm:mb-8">
          <div className="qcli-auth-logo"><AppLogo size={28} /></div>
          <div>
            <h1 className="text-xl font-bold text-heading">{appName}</h1>
            {sub && <p className="text-sm text-muted">{sub}</p>}
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}
