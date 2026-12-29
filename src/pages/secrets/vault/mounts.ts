import { useCallback, useEffect, useState } from 'react';
import { listSecretBackends } from '@qodalis/console-kit';
import type { SecretBackend, SecretMountState } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';
import { useI18n } from '../../../i18n';
import { useVaultErrorText } from './useVaultErrorText';
import type { VaultError } from './vaultError';

/**
 * The backends of the external vaults, asked once when the page opens: `undefined` while asking, `null` when the server has no mount
 * routes (404, or the person may not read secrets), a list (possibly empty: no backend plugin is installed) otherwise.
 */
export function useMountBackends(canRead: boolean): SecretBackend[] | null | undefined {
  const [found, setFound] = useState<SecretBackend[] | null | undefined>(undefined);
  useEffect(() => {
    if (!canRead) return;
    let current = true;
    listSecretBackends(consoleKitApi).then(list => { if (current) setFound(list); }, () => { if (current) setFound(null); });
    return () => { current = false; };
  }, [canRead]);
  return canRead ? found : null;
}

/** The words for a mount's state; a state this Console does not know is shown as the server wrote it. */
export function useStateLabel() {
  const { t } = useI18n();
  return useCallback((state: SecretMountState | string): string => {
    switch (state) {
      case 'ok': return t('vaultMounts.state_ok');
      case 'pending': return t('vaultMounts.state_pending');
      case 'stale': return t('vaultMounts.state_stale');
      case 'error': return t('vaultMounts.state_error');
      default: return state;
    }
  }, [t]);
}

export const stateVariant = (state: SecretMountState | string): 'success' | 'warning' | 'error' | 'neutral' =>
  state === 'ok' ? 'success' : state === 'stale' ? 'warning' : state === 'error' ? 'error' : 'neutral';

/** A mount error in the reader's language: the codes of the mount routes get their own text, the rest goes to the vault's. */
export function useMountErrorText() {
  const { t } = useI18n();
  const vaultText = useVaultErrorText();
  return useCallback((error: VaultError, mapped: readonly string[] = []): string => {
    switch (error.code) {
      case 'overlaps': return t('vaultMounts.errOverlaps');
      case 'not_empty': return t('vaultMounts.errNotEmpty');
      case 'exists': return t('vaultMounts.errExists');
      case 'version_conflict': return t('vaultMounts.errConflict');
      case 'read_only_origin': return t('vaultMounts.errOriginReadOnly');
      case 'rate_limited': return error.retryAfterSeconds !== undefined ? t('vaultMounts.errTestsLimited', { count: error.retryAfterSeconds }) : vaultText(error);
      default: return vaultText(error, mapped);
    }
  }, [t, vaultText]);
}
