import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, formatBytes, useConsole } from '@qodalis/console-kit';
import { getOperation, getOperations, type Operation } from './api';
import { useApi, useDocker, usePolling } from './DockerContext';
import { progressPercent } from './format';
import { useI18n } from './i18n';
import { CARD, ProgressBar } from './ui';

const POLL_MS = 2000;
const KEEP = 5;

/** The operation inside a `docker:operation` event (`{ type, data: Operation }`; an event that is the operation itself works too). */
export function operationOf(event: Record<string, unknown>): Operation | null {
  const data = (event.data ?? event) as Partial<Operation> | undefined;
  return data && typeof data.id === 'string' && typeof data.state === 'string' ? (data as Operation) : null;
}

/**
 * The background operations (image pulls, stack pulls) of the selected host: the server's last ones, kept current by
 * `docker:operation` events, with polling of `/operations/:id` for the running ones as the fallback (the event socket
 * may be down). `track` adds the operation a pull just returned; `onFinished` runs when one ends.
 */
export function useOperations(kinds: Array<Operation['kind']>, onFinished: () => void) {
  const api = useApi();
  const { hostInfo } = useDocker();
  const { onServerEvent } = useConsole();
  const hostName = hostInfo?.name;
  const [all, setAll] = useState<Operation[]>([]);
  const finished = useRef(onFinished);
  useEffect(() => {
    finished.current = onFinished;
  });
  const states = useRef(new Map<string, Operation['state']>());
  // Shown: the ones running when the page opened and every one seen since (not the history of finished ones)
  const [shown, setShown] = useState<Set<string>>(() => new Set());

  const upsert = useCallback((op: Operation) => {
    const before = states.current.get(op.id);
    states.current.set(op.id, op.state);
    setShown(prev => (prev.has(op.id) ? prev : new Set(prev).add(op.id)));
    setAll(prev => (prev.some(o => o.id === op.id) ? prev.map(o => (o.id === op.id ? op : o)) : [op, ...prev]));
    // Finishing as we saw it running (or when it is new and already over: a fast pull)
    if (op.state !== 'running' && before !== op.state && before !== undefined) finished.current();
    else if (op.state !== 'running' && before === undefined) finished.current();
  }, []);

  useEffect(() => {
    let live = true;
    getOperations(api)
      .then(res => {
        if (!live) return;
        for (const op of res.operations) states.current.set(op.id, op.state);
        setAll(res.operations);
        setShown(prev => new Set([...prev, ...res.operations.filter(o => o.state === 'running').map(o => o.id)]));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api]);

  useEffect(() => onServerEvent('docker:operation', event => {
    const op = operationOf(event);
    if (op) upsert(op);
  }), [onServerEvent, upsert]);

  const kindKey = kinds.join();
  const operations = useMemo(
    () => all.filter(o => shown.has(o.id) && kindKey.split(',').includes(o.kind) && (!hostName || o.host === hostName)).slice(0, KEEP),
    [all, shown, hostName, kindKey],
  );
  const running = operations.filter(o => o.state === 'running');

  usePolling(() => {
    for (const op of running) getOperation(api, op.id).then(res => upsert(res.operation)).catch(() => undefined);
  }, POLL_MS, running.length > 0);

  return { operations, track: upsert };
}

/** The compose CLI's output of a `stack-up`: a monospace panel that follows the newest line. */
function OperationLog({ lines, label }: { lines: string[]; label: string }) {
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines]);
  return (
    <pre ref={box} aria-label={label} tabIndex={0} className="m-0 p-2 h-40 overflow-auto rounded-lg bg-control font-mono text-xs leading-5 text-text whitespace-pre-wrap break-words">
      {lines.map(l => l.trimStart()).join('\n')}
    </pre>
  );
}

/** The operations as cards: title, state, a progress bar while running, the message or the error. */
export function OperationsPanel({ operations }: { operations: Operation[] }) {
  const { t, formatNumber } = useI18n();
  if (operations.length === 0) return null;
  return (
    <ul className="space-y-2" aria-label={t('docker.operations')}>
      {operations.map(op => {
        const percent = progressPercent(op.progress);
        return (
          <li key={op.id} className={`${CARD} p-3 space-y-2`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-heading font-medium break-all">{op.title}</span>
              <Badge variant={op.state === 'done' ? 'success' : op.state === 'failed' ? 'error' : 'info'} dot={op.state === 'running'}>
                {t(`docker.op.${op.state}`)}
              </Badge>
            </div>
            {op.kind === 'stack-up' && (
              <>
                {op.state === 'running' && <div className="text-xs text-muted break-all">{op.message ?? op.log?.[op.log.length - 1] ?? t('docker.op.working')}</div>}
                {op.log && op.log.length > 0 && <OperationLog lines={op.log} label={t('docker.op.output', { title: op.title })} />}
                {op.state === 'failed' && <div className="text-xs text-error font-mono break-all whitespace-pre-wrap">{op.error ?? op.message}</div>}
              </>
            )}
            {op.kind !== 'stack-up' && op.state === 'running' && (
              <>
                <ProgressBar value={percent} label={op.title} />
                <div className="text-[11px] text-subtle tabular-nums">
                  {op.progress && op.progress.total > 0
                    ? `${formatBytes(op.progress.current, formatNumber)} / ${formatBytes(op.progress.total, formatNumber)} · ${percent}%`
                    : op.message ?? t('docker.op.working')}
                </div>
              </>
            )}
            {op.kind !== 'stack-up' && op.state === 'done' && op.message && <div className="text-xs text-muted break-all">{op.message}</div>}
            {op.kind !== 'stack-up' && op.state === 'failed' && <div className="text-xs text-error font-mono break-all">{op.error ?? op.message}</div>}
          </li>
        );
      })}
    </ul>
  );
}
