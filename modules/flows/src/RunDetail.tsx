import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, ErrorState, ExtensionLink, Modal, MonoPanel, SkeletonText, useApi, useAsync, useConfirm, useConsole, useLiveReload, usePageContext, Checkbox } from '@qodalis/console-kit';
import { cancelRun, errorCode, errorMessage, getRun, listRunSteps, listTasks, retryRun, runFlow } from './api';
import FlowGraph from './builder/FlowGraph';
import { NONE } from './flowParts';
import { actorLines } from './tasks/taskParts';
import type { Abilities } from './flowsView';
import { useI18n, type Translate } from './i18n';
import { RunStatusBadge, useRunParam, WaitingText } from './RunsTab';
import { canCancel, canRetry, durationOf, formatDuration, isCached, isFinished, latestRowByNode, shownValue, statusByNode, takenEdges } from './runView';
import type { FlowRunDetail, FlowRunStep, RunError, RunTrigger, StepStatus, StepTrace, WaitingFor } from './types';
import { BUTTON, PRIMARY_BUTTON } from './ui';

/** Rows come from the server 100 at a time. */
const STEP_PAGE = 100;
/** Events about the run reload it at most once in this time. */
export const REFRESH_MS = 1000;

const STEP_VARIANT: Record<StepStatus, 'success' | 'error' | 'info' | 'warning' | 'neutral'> = {
  completed: 'success',
  failed: 'error',
  running: 'info',
  waiting: 'warning',
  skipped: 'neutral',
  cancelled: 'neutral',
  timed_out: 'warning',
};

const KNOWN_ERRORS = new Set(['command_failed', 'permission_denied', 'http_blocked', 'http_status', 'http_error', 'step_timeout', 'step_unavailable', 'config_error', 'step_error', 'step_limit', 'run_timeout', 'state_too_large', 'failed', 'limit_reached', 'forbidden']);

/** The words for an error code of a step or a run (spec sections 7 and 9); the code itself when the module does not know it. */
export function errorLabel(code: string, t: Translate): string {
  return KNOWN_ERRORS.has(code) ? t(`flows.error.${code}` as Parameters<Translate>[0]) : code;
}

export function ErrorBlock({ error }: { error: RunError }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="rounded-lg border border-error/40 bg-error/10 px-3 py-2 text-xs space-y-0.5">
      <div className="font-medium text-error">{errorLabel(error.code, t)} <span className="font-mono font-normal text-muted">{error.code}</span></div>
      {error.message && <div className="text-text break-words">{error.message}</div>}
      {error.nodeId && <div className="text-muted">{t('flows.runDetail.errorNode', { node: error.nodeId })}</div>}
    </div>
  );
}

/** The tasks a waiting run is stuck on, with who may act and a link to each (needs `flows:tasks`). */
function WaitingTasks({ runId, can }: { runId: string; can: { tasks: boolean; admin: boolean } }) {
  const { t } = useI18n();
  const api = useApi();
  const tasks = useAsync(() => (can.tasks ? listTasks(api, { run: runId, status: 'open', scope: can.admin ? 'all' : undefined, size: 20 }).catch(() => null) : Promise.resolve(null)), [api, runId, can.tasks, can.admin]);
  useLiveReload('flow:task-*', tasks.refresh, { delay: 1000 });
  const open = tasks.data?.items ?? [];
  if (open.length === 0) return null;
  return (
    <section aria-label={t('flows.runDetail.tasks')} className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 space-y-2">
      <h4 className="text-xs font-semibold text-warning">{t('flows.runDetail.tasks')}</h4>
      <ul className="space-y-1">
        {open.map(task => {
          const lines = actorLines(task.actors, t);
          return (
            <li key={task.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="font-medium text-heading">{task.title}</span>
              <span className="text-muted">{lines ? t('flows.runDetail.task.actors', { actors: lines.join('; ') }) : t('flows.tasks.view.anyone')}</span>
              <ExtensionLink to={`/tasks/${encodeURIComponent(task.id)}`} className="text-accent underline">{t('flows.runDetail.task.open')}</ExtensionLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Under the status of a queued or waiting run: what it waits for, since when and until when, with a link and what to do about it. */
function WaitingLine({ waiting, can, nodeName }: { waiting: WaitingFor; can: Abilities; nodeName: (id: string) => string }) {
  const { t, formatDate } = useI18n();
  const link = waiting.kind === 'task' && waiting.ref && can.tasks
    ? <ExtensionLink to={`/tasks/${encodeURIComponent(waiting.ref)}`} className="text-accent underline">{t('flows.waiting.openTask')}</ExtensionLink>
    : waiting.kind === 'subflow' && waiting.ref
      ? <ExtensionLink to={`/runs?run=${encodeURIComponent(waiting.ref)}`} className="text-accent underline">{t('flows.waiting.openRun')}</ExtensionLink>
      : null;
  return (
    <section aria-label={t('flows.runs.col.waiting')} className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 space-y-1 text-xs">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h4 className="font-semibold text-warning">{t('flows.runs.col.waiting')}</h4>
        <WaitingText waiting={waiting} nodeName={nodeName} />
        {waiting.nodeId && <span className="text-muted">{t('flows.waiting.atStep', { node: nodeName(waiting.nodeId) })}</span>}
        {waiting.since && <span className="text-muted">{t('flows.waiting.since', { when: formatDate(waiting.since) })}</span>}
        {waiting.until && waiting.kind !== 'timer' && waiting.kind !== 'retry' && <span className="text-muted">{t('flows.waiting.until', { when: formatDate(waiting.until) })}</span>}
        {link}
      </div>
      {(waiting.kind === 'queue' || waiting.kind === 'worker') && <p className="text-muted">{t(`flows.waiting.advice.${waiting.kind}`)}</p>}
    </section>
  );
}

/** What a debug run recorded for a step: the evaluations as "text → value", the variables, the decision and the engine's events. */
export function TraceBlock({ trace }: { trace: StepTrace }) {
  const { t, formatDate } = useI18n();
  const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
  return (
    <section aria-label={t('flows.trace.title')} className="space-y-2 rounded-lg border border-border bg-surface p-2 text-xs">
      <h5 className="font-semibold text-heading">{t('flows.trace.title')}</h5>
      {trace.mocked && <p className="text-warning">{t('flows.trace.mocked')}</p>}
      {trace.evaluations && trace.evaluations.length > 0 && (
        <div className="space-y-1">
          <div className="text-subtle">{t('flows.trace.evaluations')}</div>
          <ul className="space-y-0.5 font-mono">
            {trace.evaluations.map((e, i) => <li key={i} className="break-words"><span className="text-muted">{e.path}:</span> {e.source} <span className="text-subtle">→</span> <span className="text-text">{show(e.value)}</span></li>)}
          </ul>
        </div>
      )}
      {trace.decision && (
        <div className="space-y-1">
          <div className="text-subtle">{t('flows.trace.decision')}</div>
          <div className="font-mono break-words">{trace.decision.expression} <span className="text-subtle">→</span> {show(trace.decision.value)}{trace.decision.port && <span className="ml-2 text-muted">{t('flows.trace.decisionPort', { port: trace.decision.port })}</span>}</div>
        </div>
      )}
      {trace.vars && Object.keys(trace.vars).length > 0 && <Value label={t('flows.trace.vars')} value={trace.vars} />}
      {trace.events && trace.events.length > 0 && (
        <div className="space-y-1">
          <div className="text-subtle">{t('flows.trace.events')}</div>
          <ul className="space-y-0.5">
            {trace.events.map((e, i) => <li key={i}><span className="text-muted">{formatDate(e.at)}</span> <span className="text-text">{e.what}</span>{e.detail && <span className="text-muted"> · {e.detail}</span>}</li>)}
          </ul>
        </div>
      )}
      {trace.truncated && <p className="text-warning">{t('flows.trace.truncated')}</p>}
    </section>
  );
}

/** "Run again with this input": the published version or the draft, debug or not. */
function RunAgainDialog({ run, can, onClose, onStarted }: { run: FlowRunDetail; can: Abilities; onClose: () => void; onStarted: (runId: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const { notify } = useConsole();
  const [draft, setDraft] = useState(run.flowVersion === 0);
  const [debug, setDebug] = useState(!!run.debug);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await runFlow(api, run.flowId, { fromRun: run.id, ...(draft ? { version: 'draft' as const } : {}), ...(debug ? { debug: true } : {}) });
      notify(t('flows.runAgain.done', { runId: res?.runId ?? '' }), 'success');
      onStarted(res?.runId ?? '');
    } catch (err) {
      const code = errorCode(err);
      // In the dialog: a toast would sit behind its overlay
      setError(code === 'permission_escalation' ? t('flows.run.error.escalation', { detail: errorMessage(err) }) : code === 'not_runner' ? t('flows.error.not_runner') : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={t('flows.runAgain.button')} actions={<><button type="button" className={BUTTON} onClick={onClose}>{t('flows.cancel')}</button><button type="button" className={PRIMARY_BUTTON} disabled={busy} onClick={() => void go()}>{t('flows.runAgain.confirm')}</button></>}>
      <div className="space-y-3 text-sm">
        <p className="text-muted">{t('flows.runAgain.message', { name: run.flowName, id: run.id })}</p>
        {can.edit && (
          <>
            <Checkbox checked={draft} onChange={setDraft} label={t('flows.runAgain.draft')} />
            <Checkbox checked={debug} onChange={setDebug} label={t('flows.runAgain.debug')} />
          </>
        )}
        {error && <p role="alert" className="text-xs text-error">{error}</p>}
      </div>
    </Modal>
  );
}

export function Value({ label, value }: { label: string; value: unknown }) {
  const { t } = useI18n();
  if (value === undefined) return null;
  const shown = shownValue(value);
  return (
    <div className="space-y-1">
      <MonoPanel title={label} lines={shown.text.split('\n')} className="max-h-72" />
      {shown.truncated && <p className="text-[11px] text-warning">{t('flows.runDetail.truncated')}</p>}
    </div>
  );
}

function StepRow({ row, hidden, name, config, selected, open, onToggle, onSelect }: { hidden: boolean; row: FlowRunStep; name: string; config: Record<string, unknown> | undefined; selected: boolean; open: boolean; onToggle: () => void; onSelect: () => void }) {
  const { t } = useI18n();
  const ms = durationOf(row.startedAt, row.completedAt);
  return (
    <li id={`step-${row.seq}`} data-testid={`step-${row.seq}`} data-node={row.nodeId} className={`rounded-lg border bg-surface ${selected ? 'border-primary' : 'border-border'}`}>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
        <button type="button" onClick={onSelect} className="min-w-0 text-left font-medium text-heading hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded">{name}</button>
        <span className="font-mono text-subtle truncate">{row.type}</span>
        <Badge variant={STEP_VARIANT[row.status] ?? 'neutral'}>{t(`flows.step.status.${row.status}`)}</Badge>
        {row.visit > 1 && <span className="text-muted">{t('flows.step.visit', { n: row.visit })}</span>}
        {row.attempt > 1 && <span className="text-muted">{t('flows.step.attempt', { n: row.attempt })}</span>}
        {row.port && <span className="font-mono text-muted">→ {row.port}</span>}
        {isCached(row.output, config) && <Badge variant="info">{t('flows.step.fromCache')}</Badge>}
        <span className="ml-auto text-muted whitespace-nowrap">{ms === null ? NONE : formatDuration(ms)}</span>
        <button type="button" aria-expanded={open} aria-label={`${open ? t('flows.step.hide') : t('flows.step.show')}: ${name} #${row.seq}`} onClick={onToggle} className={BUTTON}>{open ? t('flows.step.hide') : t('flows.step.show')}</button>
      </div>
      {open && (
        <div className="space-y-2 border-t border-border p-3">
          {row.error && <ErrorBlock error={row.error} />}
          {hidden ? <DataHidden /> : <><Value label={t('flows.step.input')} value={row.input} /><Value label={t('flows.step.output')} value={row.output} /></>}
          {row.trace && <TraceBlock trace={row.trace} />}
        </div>
      )}
    </li>
  );
}

/**
 * A run over the page (`?run=<id>`): its status and facts, the run's own definition coloured by what each step did, the
 * edges taken, and the step timeline (100 rows at a time, `seq` order) with input, output and error. Cancel and Retry
 * with `flows:run`. While the run has not ended it follows the server's `flow:run-*` events for this run, reloading at
 * most once a second.
 */
export default function RunDetail({ id, can, onClose, showFlowLink }: { id: string; can: Abilities; onClose: () => void; showFlowLink: boolean }) {
  const { t, formatDate } = useI18n();
  const api = useApi();
  const { notify, onServerEvent } = useConsole();
  const { confirm, dialog } = useConfirm();
  const run = useAsync(() => getRun(api, id), [api, id]);
  const [pageCount, setPageCount] = useState(1);
  // The rows of the pages loaded so far, 100 a page in `seq` order
  const steps = useAsync(async () => {
    const all: FlowRunStep[] = [];
    let count = 0;
    for (let page = 1; page <= pageCount; page++) {
      const res = await listRunSteps(api, id, { page, size: STEP_PAGE });
      all.push(...res.items);
      count = res.total;
      if (res.items.length < STEP_PAGE) break;
    }
    return { rows: all, total: count };
  }, [api, id, pageCount]);
  const rows = useMemo(() => steps.data?.rows ?? [], [steps.data]);
  const total = steps.data?.total ?? 0;
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string; tick: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [again, setAgain] = useState(false);
  const [, openRun] = useRunParam();

  const refresh = useCallback(() => {
    run.refresh();
    steps.refresh();
  }, [run, steps]);
  const refreshRef = useRef(refresh);
  const finishedRef = useRef(false);
  useEffect(() => {
    refreshRef.current = refresh;
    finishedRef.current = !!run.data && isFinished(run.data.status);
  });

  // Follows this run's events, at most one reload a second, and not at all once the run has ended
  useEffect(() => {
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fire = () => {
      timer = undefined;
      last = Date.now();
      if (!finishedRef.current) refreshRef.current();
    };
    const off = onServerEvent('flow:run-*', event => {
      const data = (event as { data?: { runId?: string } }).data;
      if (data?.runId !== id || finishedRef.current || timer) return;
      const wait = Math.max(0, REFRESH_MS - (Date.now() - last));
      if (wait === 0) fire();
      else timer = setTimeout(fire, wait);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [onServerEvent, id]);

  const data = run.data;
  usePageContext(data ? {
    plugin: 'flows',
    kind: 'run',
    id: data.id,
    title: `${data.flowName} · ${data.id}`,
    data: { flow: data.flowName, flowId: data.flowId, flowVersion: data.flowVersion, status: data.status, ...(data.error ? { error: data.error.code } : {}) },
  } : undefined);
  const nodeName = useMemo(() => {
    const names = new Map((data?.definition.nodes ?? []).map(n => [n.id, n.name || n.id]));
    return (nodeId: string) => names.get(nodeId) ?? nodeId;
  }, [data]);
  const status = useMemo(() => statusByNode(rows), [rows]);
  const taken = useMemo(() => (data ? takenEdges(data.definition, rows) : new Set<string>()), [data, rows]);
  const latest = useMemo(() => latestRowByNode(rows), [rows]);

  const scrollTo = (seq: number) => {
    const el = document.getElementById(`step-${seq}`);
    el?.scrollIntoView?.({ block: 'nearest' });
  };
  const fromGraph = (nodeId: string) => {
    setSelected(nodeId);
    const row = latest.get(nodeId);
    if (!row) return;
    setExpanded(prev => new Set(prev).add(row.seq));
    // after the row is open
    setTimeout(() => scrollTo(row.seq), 0);
  };
  const fromRow = (row: FlowRunStep) => {
    setSelected(row.nodeId);
    setFocus(f => ({ id: row.nodeId, tick: (f?.tick ?? 0) + 1 }));
  };
  const toggle = (seq: number) => setExpanded(prev => {
    const next = new Set(prev);
    if (next.has(seq)) next.delete(seq);
    else next.add(seq);
    return next;
  });

  const doCancel = async () => {
    const ok = await confirm({ title: t('flows.runDetail.cancel.title'), message: t('flows.runDetail.cancel.message'), confirmLabel: t('flows.runDetail.cancel.confirm'), cancelLabel: t('flows.runDetail.cancel.keep'), tone: 'danger' });
    if (!ok) return;
    await act(() => cancelRun(api, id), 'flows.runDetail.cancel.done');
  };
  const doRetry = () => act(() => retryRun(api, id), 'flows.runDetail.retry.done');
  const act = async (work: () => Promise<unknown>, done: 'flows.runDetail.cancel.done' | 'flows.runDetail.retry.done') => {
    setBusy(true);
    try {
      await work();
      notify(t(done), 'success');
      refresh();
    } catch (err) {
      const code = errorCode(err);
      if (code === 'not_cancellable' || code === 'not_retryable') notify(t(`flows.runDetail.error.${code}`), 'error');
      else if (code === 'not_runner') notify(t('flows.error.not_runner'), 'error');
      else notify(errorMessage(err), 'error');
      refresh();
    } finally {
      setBusy(false);
    }
  };

  // `trigger.kind` (a payload of an older server may carry `type`)
  const trigger = data?.trigger as (Partial<RunTrigger> & { type?: string }) | string | undefined;
  const triggerKind = (() => {
    const kind = typeof trigger === 'string' ? trigger : trigger?.kind ?? trigger?.type;
    return kind ? kind.replace(/^trigger\./, '') : null;
  })();
  const triggerDetail = trigger && typeof trigger === 'object'
    ? triggerKind === 'event' ? (trigger as { event?: string }).event
      : triggerKind === 'schedule' && (trigger as { scheduledAt?: string }).scheduledAt ? formatDate((trigger as { scheduledAt: string }).scheduledAt)
        : undefined
    : undefined;

  return (
    <Modal open onClose={onClose} title={t('flows.runDetail.title', { id })} size="full">
      {run.error && !data ? (
        <ErrorState title={t('flows.runDetail.loadFailed')} error={run.error} onRetry={run.refetch} />
      ) : !data ? (
        <SkeletonText lines={8} label={t('flows.loading')} />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <RunStatusBadge status={data.status} />
            <span className="font-mono text-sm text-heading">{data.flowName}</span>
            {showFlowLink && <ExtensionLink to={`/${encodeURIComponent(data.flowId)}`} className="text-xs text-accent underline">{t('flows.runDetail.openFlow')}</ExtensionLink>}
            <div className="ml-auto flex gap-2">
              {can.run && canCancel(data.status) && <button type="button" className={BUTTON} disabled={busy} onClick={() => void doCancel()}>{t('flows.runDetail.cancel.button')}</button>}
              {can.run && isFinished(data.status) && <button type="button" className={BUTTON} disabled={busy} onClick={() => setAgain(true)}>{t('flows.runAgain.button')}</button>}
              {can.run && canRetry(data.status) && <button type="button" className={BUTTON} disabled={busy} onClick={() => void doRetry()}>{t('flows.runDetail.retry.button')}</button>}
            </div>
          </div>

          <dl className="grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
            <div><dt className="text-subtle">{t('flows.runDetail.trigger')}</dt><dd className="text-text">{triggerKind ? t(`flows.runDetail.triggerKind.${['manual', 'event', 'schedule'].includes(triggerKind) ? triggerKind : 'other'}` as Parameters<Translate>[0]) : NONE}{triggerDetail && <span className="ml-1 font-mono text-muted">{triggerDetail}</span>}</dd></div>
            <div><dt className="text-subtle">{t('flows.runs.col.startedBy')}</dt><dd className="text-text">{data.startedBy?.userName ?? NONE}</dd></div>
            <div><dt className="text-subtle">{t('flows.runs.col.version')}</dt><dd className="text-text">{data.flowVersion === 0 ? t('flows.runs.draft') : `v${data.flowVersion}`}</dd></div>
            <div><dt className="text-subtle">{t('flows.runDetail.created')}</dt><dd className="text-text">{formatDate(data.createdAt)}</dd></div>
            <div><dt className="text-subtle">{t('flows.runDetail.started')}</dt><dd className="text-text">{data.startedAt ? formatDate(data.startedAt) : NONE}</dd></div>
            <div><dt className="text-subtle">{t('flows.runDetail.completed')}</dt><dd className="text-text">{data.completedAt ? formatDate(data.completedAt) : NONE}</dd></div>
            <div><dt className="text-subtle">{t('flows.runs.col.duration')}</dt><dd className="text-text">{(() => { const ms = durationOf(data.startedAt, data.completedAt); return ms === null ? NONE : formatDuration(ms); })()}</dd></div>
            <div><dt className="text-subtle">{t('flows.runDetail.correlation')}</dt><dd className="font-mono text-text break-all">{data.correlationId ?? NONE}</dd></div>
          </dl>
          {data.error && <ErrorBlock error={data.error} />}
          {data.waitingFor && (data.status === 'waiting' || data.status === 'queued') && <WaitingLine waiting={data.waitingFor} can={can} nodeName={nodeName} />}
          {data.status === 'waiting' && <WaitingTasks runId={id} can={can} />}

          <FlowGraph definition={data.definition} nodeStatus={status} takenEdges={taken} selectedId={selected} focus={focus} onNodeClick={fromGraph} className="h-[26rem] sm:h-[42rem]" />

          <section aria-label={t('flows.runDetail.steps')} className="space-y-2">
            <h4 className="text-sm font-medium text-heading">{t('flows.runDetail.steps')}</h4>
            {steps.error && !steps.data ? (
              <ErrorState title={t('flows.runDetail.stepsFailed')} error={steps.error} onRetry={steps.refetch} />
            ) : !steps.data ? (
              <SkeletonText lines={4} label={t('flows.loading')} />
            ) : rows.length === 0 ? (
              <p className="text-xs text-muted">{t('flows.runDetail.noSteps')}</p>
            ) : (
              <ol className="space-y-2">
                {rows.map(row => (
                  <StepRow key={row.seq} hidden={data.dataHidden === true} row={row} name={nodeName(row.nodeId)} config={data.definition.nodes.find(n => n.id === row.nodeId)?.config} selected={selected === row.nodeId} open={expanded.has(row.seq)} onToggle={() => toggle(row.seq)} onSelect={() => fromRow(row)} />
                ))}
              </ol>
            )}
            {rows.length < total && (
              <button type="button" className={BUTTON} onClick={() => setPageCount(n => n + 1)}>{t('flows.runDetail.loadMore', { shown: rows.length, total })}</button>
            )}
          </section>
          <TriggerInput run={data} />
        </div>
      )}
      {dialog}
      {again && data && <RunAgainDialog run={data} can={can} onClose={() => setAgain(false)} onStarted={newId => { setAgain(false); openRun(newId); }} />}
    </Modal>
  );
}

/** The quiet note in place of data the server left out (a run that belongs to projects the person cannot see). */
function DataHidden() {
  const { t } = useI18n();
  return <p role="note" className="text-xs text-subtle">{t('flows.runDetail.dataHidden')}</p>;
}

function TriggerInput({ run }: { run: { input?: unknown; output?: unknown; dataHidden?: boolean } }) {
  const { t } = useI18n();
  if (run.dataHidden) return <DataHidden />;
  if (run.input === undefined && run.output === undefined) return null;
  return (
    <section className="grid gap-3 lg:grid-cols-2">
      <Value label={t('flows.runDetail.input')} value={run.input} />
      <Value label={t('flows.runDetail.output')} value={run.output} />
    </section>
  );
}

