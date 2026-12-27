import { useEffect, useState } from 'react';
import { useConsole } from '@qodalis/console-kit';
import { getAccess, type DataExplorerAccess, type DataExplorerSource } from '../api';
import { useI18n } from '../i18n';
import { accessLine } from './AccessTab';

/** What each source's account was last seen to be (one request per source and Refresh, shared by the cards that show it). */
const seen = new Map<string, DataExplorerAccess | null>();
const asking = new Map<string, Promise<void>>();

/** Forgets what was seen (tests). */
export function resetAccessLines(): void {
  seen.clear();
  asking.clear();
}

/** The one line under a source's badges: who it connects as and what that account may do; a click opens the Access tab. */
export default function AccessLine({ source, token, onOpen }: { source: DataExplorerSource; token: number; onOpen: () => void }) {
  const { t } = useI18n();
  const { fetch, apiBase } = useConsole();
  const key = `${apiBase}|${source.name}|${token}`;
  const [, setTick] = useState(0);
  useEffect(() => {
    if (seen.has(key) || asking.has(key)) return;
    const controller = new AbortController();
    const done = getAccess(fetch, source.name, { size: 1 }, controller.signal).then(outcome => {
      if (outcome.kind === 'cancelled') return;
      seen.set(key, outcome.kind === 'ok' ? outcome.data : null);
    }).catch(() => { seen.set(key, null); }).finally(() => asking.delete(key));
    asking.set(key, done);
    void done.then(() => setTick(n => n + 1));
  }, [fetch, key, source.name]);
  useEffect(() => {
    const pending = asking.get(key);
    if (pending) void pending.then(() => setTick(n => n + 1));
  }, [key]);
  const access = seen.get(key);
  if (!access) return null;
  const line = accessLine(t, access);
  return (
    <button
      type="button"
      onClick={onOpen}
      data-tone={line.warning ? 'warning' : 'normal'}
      title={t('access.lineHint')}
      className={`block w-full text-left text-xs leading-snug rounded px-0.5 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${line.warning ? 'text-warning' : 'text-muted'}`}
    >
      {line.warning && <span aria-hidden>⚠ </span>}
      {line.text}
    </button>
  );
}
