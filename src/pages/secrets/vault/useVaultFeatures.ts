import { useEffect, useState } from 'react';
import { getSecretEnvironments, getSecretFolder, previewImport, previewRestore } from '@qodalis/console-kit';
import type { SecretEnvironments } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';

/** What the server offers beyond the first two parts of the vault: each is probed once when the page opens. */
export interface VaultFeatures {
  /** Folder records: create, rename, delete and the access rules. */
  folders: boolean;
  /** The environments, when the server knows more than one. */
  environments: SecretEnvironments | null;
  importing: boolean;
  /** Restore and export (they come together). */
  backup: boolean;
}
const NONE: VaultFeatures = { folders: false, environments: null, importing: false, backup: false };

/** A route that answers 400 or 422 to an empty request exists; a 404 (or any other failure) means the server lacks it. */
const exists = (promise: Promise<unknown>) => promise.then(() => true, (e: { status?: number } | null) => e?.status === 400 || e?.status === 422);

/**
 * Probes the routes of part two once: the root folder record, the environments, the import and restore previews (with
 * nothing to preview, so nothing is written or audited). A feature the person may not use is not probed. The page works
 * against a server without any of them.
 */
export function useVaultFeatures({ canRead, canWrite, canAdmin }: { canRead: boolean; canWrite: boolean; canAdmin: boolean }): VaultFeatures {
  const [features, setFeatures] = useState<VaultFeatures>(NONE);
  useEffect(() => {
    let current = true;
    const api = consoleKitApi;
    void Promise.all([
      canRead ? exists(getSecretFolder(api, '')) : false,
      getSecretEnvironments(api).then(found => (found.known.length > 1 ? found : null), () => null),
      canWrite ? exists(previewImport(api, { format: 'env', content: '' })) : false,
      canAdmin ? exists(previewRestore(api, { content: '', passphrase: '' })) : false,
    ]).then(([folders, environments, importing, backup]) => { if (current) setFeatures({ folders, environments, importing, backup }); });
    return () => { current = false; };
  }, [canRead, canWrite, canAdmin]);
  return features;
}
