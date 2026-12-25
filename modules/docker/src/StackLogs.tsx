import { useCallback, useEffect, useRef, useState } from 'react';
import { ErrorState, Select, Spinner, errorText } from '@qodalis/console-kit';
import { getStackLogs, type StackLogLine } from './api';
import { useApi, useDocker, usePolling } from './DockerContext';
import { containerColor } from './containerColor';
import { stripAnsi } from './format';
import { useI18n } from './i18n';
import { BUTTON, CARD } from './ui';

const TAILS = [100, 500, 1000, 2000];
/** Lines kept in the page; older ones scroll away. */
const MAX_LINES = 5000;
const FOLLOW_MS = 2000;

const keyOf = (l: StackLogLine) => `${l.container}|${l.time ?? ''}|${l.stream}|${l.text}`;

/**
 * The merged logs of a stack's containers (`/stacks/:name/logs`): the last `tail` lines of each, then (when following)
 * every 2 s the lines newer than the last one's time. Every line starts with the container's name in its own colour;
 * stderr lines are tinted and marked.
 */
export default function StackLogs({ name }: { name: string }) {
  const { t } = useI18n();
  const api = useApi();
  const { host } = useDocker();
  const [tail, setTail] = useState(100);
  const [follow, setFollow] = useState(true);
  const [wrap, setWrap] = useState(true);
  const [lines, setLines] = useState<StackLogLine[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const cursor = useRef<string | undefined>(undefined);
  const seen = useRef(new Set<string>());
  const inFlight = useRef(false);
  const box = useRef<HTMLPreElement>(null);
  const stick = useRef(true);

  const load = useCallback(
    async (initial: boolean) => {
      if (inFlight.current) return;
      inFlight.current = true;
      try {
        const res = await getStackLogs(api, name, host, initial || !cursor.current ? { tail } : { tail: 1000, since: cursor.current });
        setError(null);
        setLines(prev => {
          const base = initial ? [] : prev;
          const fresh = initial ? res.lines : res.lines.filter(l => !seen.current.has(keyOf(l)));
          const next = [...base, ...fresh].slice(-MAX_LINES);
          const last = [...next].reverse().find(l => l.time);
          if (last?.time) cursor.current = last.time;
          seen.current = new Set(next.slice(-400).map(keyOf));
          return fresh.length === 0 && !initial ? prev : next;
        });
      } catch (e) {
        setError(errorText(e));
      } finally {
        inFlight.current = false;
        setLoading(false);
      }
    },
    [api, name, host, tail],
  );

  useEffect(() => {
    cursor.current = undefined;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    void load(true);
  }, [load]);

  usePolling(() => void load(false), FOLLOW_MS, follow && !loading);

  useEffect(() => {
    const el = box.current;
    if (el && follow && stick.current) el.scrollTop = el.scrollHeight;
  }, [lines, follow]);

  const onScroll = () => {
    const el = box.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(lines.map(l => `${l.container} | ${l.time ? `${l.time} ` : ''}${l.text}`).join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard not available: nothing to do */
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Select
          label={t('docker.logs.tail')}
          value={String(tail)}
          onChange={v => setTail(Number(v))}
          options={TAILS.map(n => ({ value: String(n), label: t('docker.logs.lines', { count: n }) }))}
        />
        <label className="inline-flex items-center gap-2 text-xs text-muted min-h-8">
          <input type="checkbox" role="switch" checked={follow} onChange={e => setFollow(e.target.checked)} />
          {t('docker.logs.follow')}
        </label>
        <label className="inline-flex items-center gap-2 text-xs text-muted min-h-8">
          <input type="checkbox" role="switch" checked={wrap} onChange={e => setWrap(e.target.checked)} />
          {t('docker.logs.wrap')}
        </label>
        <button type="button" className={BUTTON} onClick={() => void load(true)}>{t('docker.refresh')}</button>
        <button type="button" className={BUTTON} onClick={() => void copy()} disabled={lines.length === 0}>
          {copied ? t('docker.copied') : t('docker.copy')}
        </button>
        {follow && !loading && !error && <span className="text-[11px] text-success inline-flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-current" />{t('docker.logs.following')}</span>}
      </div>
      {error && <ErrorState compact title={t('docker.logs.failed')} error={error} onRetry={() => void load(true)} />}
      <div className={`${CARD} overflow-hidden`}>
        {loading && lines.length === 0 ? (
          <div className="p-6 flex justify-center"><Spinner /></div>
        ) : (
          <pre
            ref={box}
            onScroll={onScroll}
            aria-label={t('docker.view.logs')}
            tabIndex={0}
            className={`m-0 p-3 max-h-[28rem] min-h-24 overflow-auto font-mono text-xs leading-5 text-text ${wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'}`}
          >
            {lines.length === 0 ? <span className="text-subtle">{t('docker.logs.empty')}</span> : lines.map((l, i) => (
              <div key={i} data-stream={l.stream} className={l.stream === 'stderr' ? 'text-warning' : undefined}>
                <span data-container={l.container} className="font-semibold mr-2 select-none" style={{ color: containerColor(l.container) }}>{l.container}</span>
                {l.time && <span className="text-subtle mr-2 select-none">{l.time.replace('T', ' ').replace(/\.\d+Z?$|Z$/, '')}</span>}
                {stripAnsi(l.text)}
              </div>
            ))}
          </pre>
        )}
      </div>
    </div>
  );
}
