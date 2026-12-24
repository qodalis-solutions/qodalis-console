import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { identityErrorKey, providerTitle, readIdentityResult, withoutIdentityParams } from '@qodalis/console-kit';
import { useI18n } from '../i18n';

/** The account page tells its own callback (the sign-in methods card); every other page is told here. */
const ACCOUNT_PAGE = '/x/account';

/**
 * A provider sign-in or link that failed can land the signed-in person on any Console page (`?identityError=…`): the
 * error is shown once as a notice and the callback parameters leave the address, so a reload does not repeat it.
 */
export default function IdentityErrorNotice() {
  const { t } = useI18n();
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (pathname === ACCOUNT_PAGE || pathname.startsWith(`${ACCOUNT_PAGE}/`)) return;
    const params = new URLSearchParams(search);
    const result = readIdentityResult(params);
    if (!result?.error) return;
    // The provider id comes from the address: only a known name is said, never the raw text
    // eslint-disable-next-line react-hooks/set-state-in-effect -- told once, when the address carries the error
    setMessage(t(identityErrorKey(result.error), { provider: providerTitle(result.provider) ?? t('identity.thisProvider') }));
    const clean = withoutIdentityParams(params).toString();
    navigate(`${pathname}${clean ? `?${clean}` : ''}${hash}`, { replace: true });
  }, [pathname, search, hash, navigate, t]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 8000);
    return () => clearTimeout(timer);
  }, [message]);

  if (!message) return null;
  return (
    <div role="alert" className="fixed bottom-4 right-4 z-50 max-w-sm rounded-lg border border-error/30 bg-popover px-4 py-2 text-sm text-error shadow-lg">
      {message}
    </div>
  );
}
