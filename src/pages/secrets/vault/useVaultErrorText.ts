import { useCallback } from 'react';
import { useI18n } from '../../../i18n';
import type { VaultError } from './vaultError';

/** A vault error in the reader's language: the codes the server gives get their own text, anything else the server's message. */
export function useVaultErrorText() {
  const { t } = useI18n();
  return useCallback((error: VaultError): string => {
    switch (error.code) {
      case 'rate_limited': return error.retryAfterSeconds !== undefined ? t('vault.errRateLimited', { count: error.retryAfterSeconds }) : t('vault.errRateLimitedNow');
      case 'too_large': return t('vault.errTooLarge');
      case 'managed': return t('vault.errManaged');
      case 'unreadable': return t('vault.errUnreadable');
      case 'version_conflict': return t('vault.errConflict');
      case 'type_change': return t('vault.errTypeChange');
      case 'mounted': return t('vaultMounts.errMounted');
      case 'no_base': return t('vaultAdmin.errNoBase');
      case 'not_empty': return t('vaultAdmin.errNotEmpty');
      case 'invalid_export_file': return t('vaultAdmin.restoreFailed');
      default: return error.status === 429 ? t('vault.errRateLimitedNow') : error.message;
    }
  }, [t]);
}
