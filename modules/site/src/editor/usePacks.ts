import { useMemo } from 'react';
import { useApi, useAsync } from '@qodalis/console-kit';
import { disabledPackIds, getBlockPacks, scriptPackIds } from '../packsApi';

/** What the editors need of the server's block packs: the ones whose blocks fill in with a script on the live page (the canvas notes them), and the ones switched off (the picker greys them). */
export function usePacks() {
  const api = useApi();
  const packs = useAsync(() => getBlockPacks(api, { page: 1, size: 100 }).catch(() => null), [api]);
  const scriptPacks = useMemo(() => scriptPackIds(packs.data?.items ?? []), [packs.data]);
  const disabledPacks = useMemo(() => disabledPackIds(packs.data?.items ?? []), [packs.data]);
  return { scriptPacks, disabledPacks };
}
