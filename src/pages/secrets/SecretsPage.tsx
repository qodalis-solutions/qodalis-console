import { useEffect, useState } from 'react';
import { Spinner, getSecretsOverview } from '@qodalis/console-kit';
import type { SecretsOverview } from '@qodalis/console-kit';
import { consoleKitApi } from '../../api/kitApi';
import LegacySecretsPage from './LegacySecretsPage';
import VaultPage from './vault/VaultPage';

/**
 * Secrets: the vault page of the second round (folders, types, versions, expiry and rotation) when the server answers
 * `/secrets/overview`, else the first-round page unchanged (an older server answers 404). The overview is asked once per
 * time the page is shown; the page itself reads its counts from the same route.
 */
export default function SecretsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const [vault, setVault] = useState<boolean | null>(null);
  const [overview, setOverview] = useState<SecretsOverview | undefined>();
  useEffect(() => {
    let current = true;
    getSecretsOverview(consoleKitApi).then(answer => ({ ok: true as const, answer }), () => ({ ok: false as const, answer: undefined })).then(result => { if (current) { setOverview(result.answer); setVault(result.ok); } });
    return () => { current = false; };
  }, []);
  if (vault === null) return <div className="flex justify-center py-10"><Spinner /></div>;
  return vault ? <VaultPage embedded={embedded} initialOverview={overview} /> : <LegacySecretsPage embedded={embedded} />;
}
