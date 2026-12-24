import { useSyncExternalStore } from 'react';
import { getPendingHandoff, onPendingHandoff, type PendingHandoff } from '../../api/signIn';

/** The `#token=` waiting for the person's confirmation (see `consumeFragmentToken`), or null. */
export function usePendingHandoff(): PendingHandoff | null {
  return useSyncExternalStore(onPendingHandoff, getPendingHandoff, () => null);
}
