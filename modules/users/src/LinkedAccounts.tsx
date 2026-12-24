import { useState } from 'react';
import { ConfirmDialog, ProviderIcon, providerTitle, useApi, useAsync, useConsole } from '@qodalis/console-kit';
import { errorMessage, getUserLinks, unlinkUser, type User } from './api';
import { useI18n } from './i18n';
import { BUTTON, ERROR, LABEL } from './ui';

/**
 * In a user's details (administrators): the accounts they sign in with besides a password (Identity plugin), each with
 * Unlink. Shown only when the server has the endpoint, the caller may read users and the user has linked accounts.
 */
export default function LinkedAccounts({ user }: { user: User }) {
  const { t, formatRelative } = useI18n();
  const api = useApi();
  const { hasPermission } = useConsole();
  const canRead = hasPermission('users:read');
  // Without the permission the request is not made (it would only answer 403)
  const { data, error, refresh } = useAsync(async () => (canRead ? getUserLinks(api, user.id) : null), [api, user.id, canRead]);
  const [removing, setRemoving] = useState<string | null>(null);
  const canUnlink = hasPermission('users:update') || hasPermission('users:write');

  if (!canRead) return null;
  if (error) return <div role="alert" className={ERROR}>{t('identity.loadFailed', { message: error })}</div>;
  if (!data || data.length === 0) return null;
  const titleOf = (provider: string) => data.find(l => l.provider === provider)?.title ?? providerTitle(provider) ?? provider;

  async function confirm() {
    if (!removing) return;
    try {
      await unlinkUser(api, user.id, removing);
    } catch (err) {
      throw Object.assign(new Error(t('identity.unlinkFailed', { message: errorMessage(err) })), { cause: err });
    }
    setRemoving(null);
    refresh();
  }

  return (
    <div>
      <span id={`links-${user.id}`} className={LABEL}>{t('identity.adminTitle')}</span>
      <ul aria-labelledby={`links-${user.id}`} className="divide-y divide-border border border-border rounded-lg">
        {data.map(link => (
          <li key={link.provider} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span className="flex items-center gap-2 min-w-0 text-sm text-text">
              <ProviderIcon name={link.icon ?? link.provider} size={16} className="shrink-0" />
              <span className="min-w-0 break-words">
                {titleOf(link.provider)}{link.login ? ` · ${link.login}` : ''}
                <span className="text-muted"> · {link.lastUsedAt ? t('identity.lastUsed', { when: formatRelative(link.lastUsedAt) }) : t('identity.neverUsed')}</span>
              </span>
            </span>
            {canUnlink && (
              <button type="button" className={BUTTON} aria-label={t('identity.unlinkNamed', { provider: titleOf(link.provider) })} onClick={() => setRemoving(link.provider)}>
                {t('identity.unlink')}
              </button>
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={removing !== null}
        tone="danger"
        title={t('identity.unlinkTitle', { provider: removing ? titleOf(removing) : '' })}
        message={t('identity.adminUnlinkConfirm', { provider: removing ? titleOf(removing) : '', name: user.name })}
        confirmLabel={t('identity.unlink')}
        busyLabel={t('identity.unlinking')}
        onConfirm={confirm}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}
