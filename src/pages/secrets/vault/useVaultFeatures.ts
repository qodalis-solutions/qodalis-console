import { useEffect, useState } from 'react';
import { environmentsOfOverview, getSecretEnvironments, getSecretFolder, previewImport, previewRestore } from '@qodalis/console-kit';
import { vaultError } from './vaultError';
import type { SecretEnvironments, SecretsOverview } from '@qodalis/console-kit';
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
const NONE = { folders: false, importing: false, backup: false };

/** A route that answers an empty request, or refuses it with 400 or 422, exists; a 404 (or any other failure) means the server lacks it. */
const exists = (promise: Promise<unknown>) => promise.then(() => true, (e: unknown) => { const status = vaultError(e).status; return status === 400 || status === 422; });

/**
 * The folder records exist when the probe path answers 200, or 404 as the vault says it ("no folder x", code `not_found`). A server
 * that has the vault but not this route answers 400 `invalid_name` or 404 "no such route": no folder records there.
 */
const hasFolders = (promise: Promise<unknown>) => promise.then(() => true, (e: unknown) => {
  const error = vaultError(e);
  return error.status === 404 && error.code === 'not_found' && /^no folder\b/.test(error.message);
});

/**
 * Probes the routes of part two once: a folder record that does not exist (the vault answers 404 for it), `GET /environments`, the
 * import and restore previews (with nothing to preview, so nothing is written or audited). A feature the person may not use is not
 * probed. The environments come from the route, else from the overview the page already has. The page works against a server
 * without any of them.
 */
export function useVaultFeatures({ canRead, canWrite, canAdmin, overview }: { canRead: boolean; canWrite: boolean; canAdmin: boolean; overview?: SecretsOverview }): VaultFeatures {
  const [probed, setProbed] = useState(NONE);
  const [route, setRoute] = useState<SecretEnvironments | null>(null);
  useEffect(() => {
    let current = true;
    const api = consoleKitApi;
    void Promise.all([
      canRead ? hasFolders(getSecretFolder(api, 'probe')) : false,
      getSecretEnvironments(api),
      canWrite ? exists(previewImport(api, { format: 'env', content: '' })) : false,
      canAdmin ? exists(previewRestore(api, { file: '', passphrase: '' })) : false,
    ]).then(([folders, environments, importing, backup]) => { if (current) { setProbed({ folders, importing, backup }); setRoute(environments); } });
    return () => { current = false; };
  }, [canRead, canWrite, canAdmin]);
  const found = route ?? environmentsOfOverview(overview);
  return { ...probed, environments: found.known.length > 1 ? found : null };
}
