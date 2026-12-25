import { useMemo } from 'react';
import { flatSubscribe, useWebSocket } from '../context/WebSocketContext';
import { useLiveReloadFrom, type LiveReloadOptions } from '@qodalis/console-kit';

export { LIVE_RELOAD_DELAY, JOB_STATE_RELOAD_DELAY, matchesEventPattern } from '@qodalis/console-kit';
export type { ServerEvent, LiveReloadOptions } from '@qodalis/console-kit';

/** {@link useLiveReloadFrom} on the Console's events socket. */
export function useLiveReload(patterns: string | readonly string[], reload: () => void, options: LiveReloadOptions = {}) {
  const { subscribe } = useWebSocket();
  const flat = useMemo(() => flatSubscribe(subscribe), [subscribe]);
  useLiveReloadFrom(flat, patterns, reload, options);
}
