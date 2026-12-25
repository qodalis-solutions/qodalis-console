import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, SkeletonText, useApi, useAsync, useConsole } from '@qodalis/console-kit';
import { debugRun, errorCode, errorMessage, getRun, listRunSteps, runFlow } from '../api';
import { useI18n } from '../i18n';
import { ErrorBlock, TraceBlock, Value } from '../RunDetail';
import { RunStatusBadge } from '../RunsTab';
import { isFinished, latestRowByNode } from '../runView';
import type { FlowNode, FlowRunDetail, FlowRunStep } from '../types';
import { BUTTON, INPUT } from '../ui';
import type { Catalog } from './definition';
import { isTrigger, portsOf } from './definition';

const DEBUG_REFRESH_MS = 300;
const storageKey = (flowId: string) => `qcli.flows.breakpoints.${flowId}`;

/** The breakpoints of a flow (step ids), kept in the browser per flow. */
export function useBreakpoints(flowId: string): [ReadonlySet<string>, (id: string) => void] {
  const [set, setSet] = useState<ReadonlySet<string>>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(storageKey(flowId)) ?? '[]') as unknown;
      return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  });
  const toggle = useCallback((id: string) => setSet(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    try { localStorage.setItem(storageKey(flowId), JSON.stringify([...next])); } catch { /* the breakpoints stay for this page */ }
    return next;
  }), [flowId]);
  return [set, toggle];
}

export interface DebugSession {
  run: FlowRunDetail | null;
  rows: FlowRunStep[];
  refresh: () => void;
  error: string | null;
}

/** The debug run: the run and its step rows, following the server's `flow:run-*` events for it (at most one reload in 300 ms). */
export function useDebugSession(runId: string | null): DebugSession {
  const api = useApi();
  const { onServerEvent } = useConsole();
  const load = useAsync(async () => {
    if (!runId) return null;
    const [run, steps] = await Promise.all([getRun(api, runId), listRunSteps(api, runId, { page: 1, size: 100 })]);
    return { run, rows: steps.items };
  }, [api, runId]);
  const refreshRef = useRef(load.refresh);
  useEffect(() => { refreshRef.current = load.refresh; });
  useEffect(() => {
    if (!runId) return undefined;
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = onServerEvent('flow:run-*', event => {
      const data = (event as { data?: { runId?: string } }).data;
      if (data?.runId !== runId || timer) return;
      const fire = () => { timer = undefined; last = Date.now(); refreshRef.current(); };
      const wait = Math.max(0, DEBUG_REFRESH_MS - (Date.now() - last));
      if (wait === 0) fire();
      else timer = setTimeout(fire, wait);
    });
    return () => { off(); clearTimeout(timer); };
  }, [onServerEvent, runId]);
  return { run: load.data?.run ?? null, rows: load.data?.rows ?? [], refresh: load.refresh, error: load.error };
}

export type Mocks = Record<string, { port: string; output?: unknown }>;

/** The toolbar of a debug run: where it stands and Step, Continue, Stop, Restart, Close. */
export function DebugBar({ flowId, published = false, session, runId, breakpoints, mocks, nameOf, onRestarted, onClose }: {
  flowId: string; /** A code flow has no draft. */ published?: boolean; session: DebugSession; runId: string; breakpoints: ReadonlySet<string>; mocks: Mocks; nameOf: (id: string) => string; onRestarted: (runId: string) => void; onClose: () => void;
}) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const [busy, setBusy] = useState(false);
  const run = session.run;
  const paused = run?.waitingFor?.kind === 'debugger';
  const ended = !!run && isFinished(run.status);
  const fail = (err: unknown) => {
    const code = errorCode(err);
    notify(code === 'not_paused' || code === 'not_debug' || code === 'forbidden' ? t(`flows.debug.error.${code}`) : errorMessage(err), 'error');
  };
  const act = async (action: 'step' | 'continue' | 'stop') => {
    setBusy(true);
    try {
      await debugRun(api, runId, { action, breakpoints: [...breakpoints], mocks });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
      session.refresh();
    }
  };
  const restart = async () => {
    setBusy(true);
    try {
      if (run && !ended) await debugRun(api, runId, { action: 'stop' }).catch(() => undefined);
      const res = await runFlow(api, flowId, { ...(published ? {} : { version: 'draft' as const }), debug: true, pause: 'first', fromRun: runId, ...(breakpoints.size > 0 ? { breakpoints: [...breakpoints] } : {}), ...(Object.keys(mocks).length > 0 ? { mocks } : {}) });
      if (res?.runId) onRestarted(res.runId);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="toolbar" aria-label={t('flows.builder.debug')} className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/40 bg-primary/5 px-3 py-2 text-xs">
      <Badge variant="info">{t('flows.builder.debug')}</Badge>
      {run ? <RunStatusBadge status={run.status} /> : <SkeletonText lines={1} label={t('flows.loading')} />}
      <span className="text-muted" role="status">
        {paused && run?.waitingFor?.nodeId ? t('flows.debug.pausedBefore', { node: nameOf(run.waitingFor.nodeId) }) : ended ? t('flows.debug.ended') : run ? t('flows.debug.running') : ''}
      </span>
      <div className="ml-auto flex flex-wrap gap-2">
        <button type="button" className={BUTTON} disabled={busy || !paused} onClick={() => void act('step')}>{t('flows.debug.step')}</button>
        <button type="button" className={BUTTON} disabled={busy || !paused} onClick={() => void act('continue')}>{t('flows.debug.continue')}</button>
        <button type="button" className={BUTTON} disabled={busy || !run || ended} onClick={() => void act('stop')}>{t('flows.debug.stop')}</button>
        <button type="button" className={BUTTON} disabled={busy || !run} onClick={() => void restart()}>{t('flows.debug.restart')}</button>
        <button type="button" className={BUTTON} onClick={onClose}>{t('flows.debug.close')}</button>
      </div>
    </div>
  );
}

/** The panel of a debug run for the selected step: what it saw and did, the run's variables, and "Skip with this output" for a step that has not run. */
export function DebugPanel({ node, session, catalog, mock, onMock, onUnmock }: {
  node: FlowNode | null; session: DebugSession; catalog: Catalog; mock?: Mocks[string]; onMock: (id: string, mock: Mocks[string]) => void; onUnmock: (id: string) => void;
}) {
  const { t } = useI18n();
  const latest = useMemo(() => latestRowByNode(session.rows), [session.rows]);
  const row = node ? latest.get(node.id) : undefined;
  // The variables as they are now (the run's state), else as the latest step with a trace saw them
  const vars = useMemo(() => session.run?.state?.vars ?? [...session.rows].reverse().find(r => r.trace?.vars)?.trace?.vars, [session.run, session.rows]);
  const ended = !!session.run && isFinished(session.run.status);
  const mockable = !!node && !row && !ended && !isTrigger(node, catalog) && node.type !== 'control.end' && node.type !== 'control.fail';
  return (
    <aside aria-label={t('flows.debug.panel')} className="min-w-0 rounded-xl border border-border bg-surface p-3 order-3 lg:order-none lg:min-h-0 lg:overflow-y-auto space-y-3">
      {!node ? (
        <p className="text-xs text-muted">{t('flows.debug.selectStep')}</p>
      ) : (
        <>
          <h3 className="text-sm font-medium text-heading">{node.name || node.id}</h3>
          {row ? (
            <div className="space-y-2">
              <Badge variant={row.status === 'failed' ? 'error' : row.status === 'completed' ? 'success' : 'neutral'}>{t(`flows.step.status.${row.status}`)}</Badge>
              {row.port && <span className="ml-2 font-mono text-xs text-muted">→ {row.port}</span>}
              {row.error && <ErrorBlock error={row.error} />}
              <Value label={t('flows.step.input')} value={row.input} />
              <Value label={t('flows.step.output')} value={row.output} />
              {row.trace && <TraceBlock trace={row.trace} />}
            </div>
          ) : (
            <p className="text-xs text-muted">{t('flows.debug.notRun')}</p>
          )}
          {mock && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-warning">
              <span>{t('flows.debug.mock.pending', { port: mock.port })}</span>
              <button type="button" className={BUTTON} onClick={() => onUnmock(node.id)}>{t('flows.debug.mock.remove')}</button>
            </div>
          )}
          {mockable && !mock && <MockForm key={node.id} node={node} ports={portsOf(node, catalog).filter(p => p !== 'error')} onApply={m => onMock(node.id, m)} />}
        </>
      )}
      {vars && <Value label={t('flows.debug.vars')} value={vars} />}
    </aside>
  );
}

function MockForm({ node, ports, onApply }: { node: FlowNode; ports: string[]; onApply: (mock: Mocks[string]) => void }) {
  const { t } = useI18n();
  const [port, setPort] = useState(ports[0] ?? 'out');
  const [text, setText] = useState('{}');
  let invalid = false;
  let output: unknown;
  try { output = text.trim() ? JSON.parse(text) : undefined; } catch { invalid = true; }
  return (
    <section aria-label={t('flows.debug.mock.title')} className="space-y-2 text-xs">
      <h4 className="font-semibold text-heading">{t('flows.debug.mock.title')}</h4>
      <label className="block text-muted" htmlFor={`mock-port-${node.id}`}>{t('flows.debug.mock.port')}</label>
      <select id={`mock-port-${node.id}`} className={INPUT} value={port} onChange={e => setPort(e.target.value)}>
        {ports.map(p => <option key={p} value={p}>{p.startsWith('case:') ? p.slice(5) : p}</option>)}
      </select>
      <label className="block text-muted" htmlFor={`mock-out-${node.id}`}>{t('flows.debug.mock.output')}</label>
      <textarea id={`mock-out-${node.id}`} rows={4} spellCheck={false} className={`${INPUT} font-mono`} value={text} aria-invalid={invalid} onChange={e => setText(e.target.value)} />
      {invalid && <p role="alert" className="text-error">{t('flows.debug.mock.invalid')}</p>}
      <button type="button" className={BUTTON} disabled={invalid} onClick={() => onApply({ port, ...(output !== undefined ? { output } : {}) })}>{t('flows.debug.mock.apply')}</button>
    </section>
  );
}
