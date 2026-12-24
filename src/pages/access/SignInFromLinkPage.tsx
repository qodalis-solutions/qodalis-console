import { useEffect, useState } from 'react';
import { acceptPendingHandoff, dropPendingHandoff, type PendingHandoff } from '../../api/signIn';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../i18n';
import FullPageCard from './FullPageCard';

/** Who a token is, asked with the token held in memory only: the account's name, or null when the server refuses it. */
async function whoIs(token: string): Promise<string | null> {
  try {
    const res = await fetch('/api/v1/qcli/auth/me', { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } });
    if (!res.ok) return null;
    const body = (await res.json()) as { username?: unknown; name?: unknown } | null;
    const name = typeof body?.username === 'string' ? body.username : typeof body?.name === 'string' ? body.name : '';
    return name || null;
  } catch {
    return null;
  }
}

const PRIMARY = 'w-full py-2.5 rounded-lg bg-primary hover:bg-primary-hover text-on-primary font-medium transition-colors qcli-auth-submit focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--qcli-popover)]';
const SECONDARY = 'w-full py-2.5 rounded-lg bg-field border border-field-border text-text hover:bg-control-hover font-medium transition-colors';

/**
 * A link carried a session token the Console did not ask for (anyone can craft one with their own session): the
 * address is already clean; nothing is stored until the person says so. A token the server does not accept shows
 * nothing at all and is forgotten.
 */
export default function SignInFromLinkPage({ handoff }: { handoff: PendingHandoff }) {
  const { t } = useI18n();
  const { user, retry } = useAuth();
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void whoIs(handoff.token).then(who => {
      if (cancelled) return;
      if (who === null) dropPendingHandoff();
      else setName(who);
    });
    return () => {
      cancelled = true;
    };
  }, [handoff]);

  if (name === null) return null;

  const current = user?.username;
  const switching = current !== undefined && current !== name;
  return (
    <FullPageCard>
      <h2 className="text-lg font-semibold text-heading mb-2">{t('access.linkTitle')}</h2>
      <p className="text-sm text-text mb-2">{t('access.linkBody', { name })}</p>
      {switching && <p className="text-sm font-medium text-heading mb-2">{t('access.linkSwitch', { current, name })}</p>}
      <div className="mt-5 space-y-2">
        <button type="button" className={PRIMARY} onClick={() => { acceptPendingHandoff(); void retry(); }}>
          {t('access.linkContinue', { name })}
        </button>
        <button type="button" className={SECONDARY} onClick={dropPendingHandoff}>{t('access.linkCancel')}</button>
      </div>
    </FullPageCard>
  );
}
