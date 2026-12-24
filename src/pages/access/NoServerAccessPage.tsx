import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../i18n';
import FullPageCard from './FullPageCard';

/** An account the server lets sign in but not use (`/auth/me` says `"serverAccess": false`): no shell, no navigation. */
export default function NoServerAccessPage() {
  const { t } = useI18n();
  const { user, logout } = useAuth();
  return (
    <FullPageCard>
      <h2 role="alert" className="text-lg font-semibold text-heading mb-2">{t('access.noAccessTitle')}</h2>
      {user && <p className="text-sm text-muted mb-5">{t('access.noAccessSignedInAs', { name: user.username })}</p>}
      <button
        type="button"
        onClick={logout}
        className="w-full py-2.5 rounded-lg bg-field border border-field-border text-text hover:bg-control-hover font-medium transition-colors"
      >
        {t('access.signOut')}
      </button>
    </FullPageCard>
  );
}
