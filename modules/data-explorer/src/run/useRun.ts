import { useCallback, useEffect, useRef, useState } from 'react';
import { useConsole } from '@qodalis/console-kit';
import {
  cancelRequest, executeDataExplorerQuery, explainQuery,
  type DataExplorerConfirmation, type DataExplorerPlan, type DataExplorerRefusalCode, type DataExplorerResult, type DataExplorerResultSet,
  MAX_QUERY_LENGTH, QUERY_TOO_LONG_MESSAGE, type DataExplorerSource, type ExecuteOutcome, type WireParameterType,
} from '../api';
import { capabilitiesOf, hasParameters, parameterStyleFor } from '../capabilities';
import { activeRows, buildRunRequest, parameterScope, queryParameterNames, saveParameters } from '../parameters';
import { addHistory, loadHistory, saveHistory, type HistoryOutcome } from '../state/history';
import type { Tab } from '../state/tabs';

/** Which part of the tab's text a run sends. */
export type RunMode = 'all' | 'selection' | 'statement';

/** What a run sent: the text and the part of the tab it came from. */
export interface RunRequest {
  mode: RunMode;
  /** The text sent (the whole tab text for `all`). */
  text: string;
  /** `statement`: the position of the statement among the text's statements. */
  statementIndex?: number;
  /** The parameters sent (as they were when the run started: an export and "Run anyway" send these, not the tab's current ones). */
  parameters?: Record<string, unknown>;
  /** The type each of `parameters` was bound as (sent with them: "Run anyway" and an export send these too). */
  parameterTypes?: Record<string, WireParameterType>;
  /** The run was the answer to a write question (it carried the confirmation token, or `confirmed: true` for a server that sends none): what it ran may have changed data. */
  confirmed?: boolean;
}

/** What a finished run gave. A cancelled run has no outcome: its state's `status` is `cancelled`. */
export type RunOutcome =
  | { kind: 'rows'; result: DataExplorerResult; results: DataExplorerResultSet[]; messages: string[] }
  | { kind: 'refused'; code: DataExplorerRefusalCode; message: string; executedQuery?: string }
  | { kind: 'failed'; message: string; executionTime?: number; executedQuery?: string; results?: DataExplorerResultSet[]; messages?: string[] }
  /**
   * A write the server did not run until it is confirmed. `Run anyway` sends the run's `request` again with the
   * confirmation's token (kept here, with the exact request it was issued for), or `confirmed: true` when there is none.
   * `renewed`: the answer to a confirmed call was a new question (the token had expired or was refused).
   */
  | { kind: 'confirmation'; confirmation: DataExplorerConfirmation; message: string; executedQuery?: string; renewed?: boolean };

/** One run of a tab. */
export interface RunState {
  /** The tab's run counter: only the highest one may write its result. */
  seq: number;
  requestId: string;
  /** The tab's source when it ran (a tab moved to another source does not show it). */
  source: string;
  request: RunRequest;
  /** The whole text of the tab when the run started. */
  tabText: string;
  /** The tab's parameter rows when the run started, as JSON: a question about a write is withdrawn when they change. */
  tabParameters: string;
  status: 'running' | 'cancelled' | 'done';
  /** `Date.now()` when it started. */
  startedAt: number;
  /** Milliseconds from the start to the answer or the cancel; 0 while running (components read the clock with `useElapsed`). */
  elapsedMs: number;
  /** How the source cancels: `database` stops the query, `request` only stops waiting for it. */
  cancel: 'database' | 'request';
  /** Set when `status` is `done`. */
  outcome?: RunOutcome;
}

/** What Explain gave for a tab. */
export type PlanState =
  | { status: 'loading' }
  | { status: 'ok'; source: string; query: string; plan: DataExplorerPlan }
  | { status: 'failed'; message: string; code?: DataExplorerRefusalCode };

/** What the results area of a tab reads. */
export interface TabRunState {
  run?: RunState;
  plan?: PlanState;
}

export interface RunSpec {
  mode?: RunMode;
  /** Selection and statement runs: the text to send. */
  text?: string;
  statementIndex?: number;
  /**
   * The answer to a write confirmation: `token` is the confirmation's own (sent as `confirmationToken`); without one (a server
   * from before enforced confirmation) the request carries `confirmed: true`. Always with `resend`.
   */
  confirm?: { token?: string };
  /** Sends this request again exactly (text, statement, parameters and their types): the answer to a write confirmation. */
  resend?: RunRequest;
}

export interface UseRunOptions {
  sources: readonly DataExplorerSource[];
  /** The tab as it is now. */
  getTab: (id: string) => Tab | undefined;
  /** An answer was applied (not a cancel): `clean` when the whole text ran and has not changed since. */
  onSettled: (tabId: string, info: { clean: boolean }) => void;
  /** The tab that is shown: its result is never dropped to make room (see `trimRuns`). */
  shown?: () => string | undefined;
}

/** The most rows the results of all tabs may hold together; older results of tabs that are not shown are dropped beyond it. */
export const MAX_HELD_ROWS = 100_000;

const rowsHeld = (state: TabRunState | undefined): number => {
  const outcome = state?.run?.outcome;
  const sets = outcome?.kind === 'rows' ? outcome.results : outcome?.kind === 'failed' ? outcome.results ?? [] : [];
  return sets.reduce((n, set) => n + set.rows.length, 0);
};

/**
 * Keeps the results of the tabs within `budget` rows: the tabs in `keep` stay, then the most recent runs, and the
 * results of the others are dropped (their plan stays). Returns `runs` itself when nothing is dropped.
 */
export function trimRuns(runs: Record<string, TabRunState>, keep: ReadonlySet<string>, budget = MAX_HELD_ROWS): Record<string, TabRunState> {
  let total = 0;
  for (const state of Object.values(runs)) total += rowsHeld(state);
  if (total <= budget) return runs;
  const droppable = Object.entries(runs)
    .filter(([id, state]) => !keep.has(id) && rowsHeld(state) > 0)
    .sort((a, b) => (a[1].run?.startedAt ?? 0) - (b[1].run?.startedAt ?? 0));
  const out = { ...runs };
  for (const [id, state] of droppable) {
    if (total <= budget) break;
    total -= rowsHeld(state);
    out[id] = { ...state, run: undefined };
  }
  return out;
}

const makeId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

const historyOutcome = (outcome: RunOutcome | undefined): HistoryOutcome =>
  !outcome ? 'cancelled' : outcome.kind === 'rows' ? 'ok' : outcome.kind === 'failed' ? 'failed' : 'refused';

/**
 * The runs of the page's tabs, one at a time per tab, each on its own so they go on while another tab is shown. A
 * run has a request id and an abort signal; `cancel` aborts the request and tells the server (`/cancel`, whose answer is
 * never an error). Every run of a tab has a number: an answer is written only by the tab's latest run and only if it was
 * not cancelled, so a late answer never replaces a newer result.
 */
export function useRun({ sources, getTab, onSettled, shown }: UseRunOptions) {
  const { fetch, apiBase, user } = useConsole();
  const scope = parameterScope(apiBase, user.id);
  const [runs, setRuns] = useState<Record<string, TabRunState>>({});
  const live = useRef(new Map<string, { seq: number; requestId: string; controller: AbortController; source: string; text: string; startedAt: number }>());
  const seqs = useRef(new Map<string, number>());
  const explainSeqs = useRef(new Map<string, number>());
  const latest = useRef({ sources, getTab, onSettled, shown });
  useEffect(() => { latest.current = { sources, getTab, onSettled, shown }; });

  useEffect(() => {
    const controllers = live.current;
    return () => {
      for (const entry of controllers.values()) entry.controller.abort();
      controllers.clear();
    };
  }, []);

  const patch = useCallback((tabId: string, change: (state: TabRunState) => TabRunState) => {
    setRuns((prev) => ({ ...prev, [tabId]: change(prev[tabId] ?? {}) }));
  }, []);

  const remember = useCallback((source: string, text: string, outcome: HistoryOutcome, durationMs: number, rows: number) => {
    const entry = { id: makeId(), source, text, at: new Date().toISOString(), durationMs, rows, outcome };
    saveHistory(user.id, apiBase, source, addHistory(loadHistory(user.id, apiBase, source), entry));
  }, [user.id, apiBase]);

  const run = useCallback((tab: Tab, spec: RunSpec = {}) => {
    const { sources: all, getTab: current } = latest.current;
    const source = all.find((s) => s.name === tab.source);
    const again = spec.resend;
    const mode = again?.mode ?? spec.mode ?? 'all';
    const text = again?.text ?? (mode === 'all' ? tab.text : spec.text ?? tab.text);
    // One run at a time per tab: a second Run while one is on its way is ignored
    if (!source || !text.trim() || live.current.has(tab.id)) return;
    const caps = capabilitiesOf(source);
    const rows = tab.parameters ?? [];
    const usesParameters = hasParameters(source);
    // A request sent again (the answer to a question about a write) carries its own parameters, whatever the rows say now
    const wire = buildRunRequest(text, rows, usesParameters, parameterStyleFor(source));
    if (usesParameters && !again && wire.invalid.length > 0) return;
    if (usesParameters) saveParameters(source.name, tab.text, activeRows(rows, queryParameterNames(tab.text, parameterStyleFor(source))), scope);
    const parameters = again ? again.parameters : wire.parameters;
    const parameterTypes = again ? again.parameterTypes : wire.parameterTypes;
    const confirm = again ? spec.confirm : undefined;
    if (text.length > MAX_QUERY_LENGTH) {
      // The server would refuse it with the same words: it is not sent
      const seq = (seqs.current.get(tab.id) ?? 0) + 1;
      seqs.current.set(tab.id, seq);
      const request: RunRequest = { mode, text };
      patch(tab.id, (state) => ({
        ...state,
        run: { seq, requestId: makeId(), source: source.name, request, tabText: tab.text, tabParameters: JSON.stringify(rows), status: 'done', startedAt: Date.now(), elapsedMs: 0, cancel: caps.cancel, outcome: { kind: 'refused', code: 'query_too_long', message: QUERY_TOO_LONG_MESSAGE } },
      }));
      return;
    }

    const seq = (seqs.current.get(tab.id) ?? 0) + 1;
    seqs.current.set(tab.id, seq);
    const requestId = makeId();
    const controller = new AbortController();
    const startedAt = Date.now();
    live.current.set(tab.id, { seq, requestId, controller, source: source.name, text, startedAt });
    const statementIndex = again ? again.statementIndex : spec.statementIndex;
    const request: RunRequest = {
      mode, text,
      ...(statementIndex !== undefined ? { statementIndex } : {}),
      ...(parameters ? { parameters, ...(parameterTypes ? { parameterTypes } : {}) } : {}),
      ...(confirm ? { confirmed: true } : {}),
    };
    const tabParameters = JSON.stringify(rows);
    patch(tab.id, (state) => ({
      ...state,
      run: { seq, requestId, source: source.name, request, tabText: tab.text, tabParameters, status: 'running', startedAt, elapsedMs: 0, cancel: caps.cancel },
    }));

    const writable = source.readOnly === false;
    void executeDataExplorerQuery(fetch, source.name, wire.query, parameters, {
      requestId,
      signal: controller.signal,
      ...(parameters && parameterTypes ? { parameterTypes } : {}),
      // Servers from before enforced confirmation ask only when told to and take `confirmed`; the others ignore both
      ...(writable ? { confirmWrites: true } : {}),
      // One path: the token of the question when it has one, `confirmed: true` when it has none
      ...(confirm ? (confirm.token ? { confirmationToken: confirm.token } : { confirmed: true }) : {}),
    }).catch((err: unknown): ExecuteOutcome => ({ kind: 'failed', message: err instanceof Error ? err.message : String(err) })).then((outcome) => {
      const mine = live.current.get(tab.id);
      // Cancelled, or another run has started since: the answer is not for the tab any more
      if (!mine || mine.seq !== seq) return;
      live.current.delete(tab.id);
      if (outcome.kind === 'cancelled') return;
      const elapsedMs = Date.now() - startedAt;
      const done = (state: TabRunState, fields: Partial<RunState>): TabRunState =>
        state.run?.seq === seq ? { ...state, run: { ...state.run, elapsedMs, ...fields } } : state;
      if (outcome.kind === 'refused' && outcome.code === 'cancelled') {
        // Cancelled somewhere else (another browser, the server): the same as pressing Cancel here
        patch(tab.id, (state) => done(state, { status: 'cancelled' }));
        remember(source.name, text, 'cancelled', elapsedMs, 0);
        return;
      }
      const shown: RunOutcome = outcome.kind === 'refused' && outcome.code === 'confirmation_required' && outcome.confirmation
        ? { kind: 'confirmation', confirmation: outcome.confirmation, message: outcome.message, ...(outcome.executedQuery ? { executedQuery: outcome.executedQuery } : {}), ...(confirm ? { renewed: true } : {}) }
        : (outcome as RunOutcome);
      const now = current(tab.id);
      // A question about a write is withdrawn when the text or the parameters changed while the server was answering
      if (shown.kind === 'confirmation' && now && (now.text !== tab.text || JSON.stringify(now.parameters ?? []) !== tabParameters)) {
        patch(tab.id, (state) => (state.run?.seq === seq ? { ...state, run: undefined } : state));
        return;
      }
      setRuns((prev) => {
        const state = prev[tab.id];
        if (!state?.run || state.run.seq !== seq) return prev;
        const next = { ...prev, [tab.id]: done(state, { status: 'done', outcome: shown }) };
        return trimRuns(next, new Set([tab.id, latest.current.shown?.() ?? '']));
      });
      if (shown.kind !== 'confirmation') {
        const rowCount = shown.kind === 'rows' ? shown.results.reduce((n, set) => n + set.rowCount, 0) : 0;
        remember(source.name, text, historyOutcome(shown), shown.kind === 'rows' ? shown.result.executionTime ?? elapsedMs : elapsedMs, rowCount);
      }
      const clean = mode === 'all' && shown.kind !== 'confirmation' && now?.text === tab.text;
      latest.current.onSettled(tab.id, { clean });
    });
  }, [fetch, patch, remember, scope]);

  /** Stops the tab's run: the request is aborted, the server is told, and the run is `cancelled` at once. */
  const cancel = useCallback((tabId: string) => {
    const mine = live.current.get(tabId);
    if (!mine) return;
    live.current.delete(tabId);
    mine.controller.abort();
    // The answer of /cancel does not matter (404 when the query already ended or another copy of the server runs it)
    void cancelRequest(fetch, mine.requestId).catch(() => undefined);
    const elapsedMs = Date.now() - mine.startedAt;
    setRuns((prev) => {
      const state = prev[tabId];
      if (!state?.run || state.run.seq !== mine.seq) return prev;
      return { ...prev, [tabId]: { ...state, run: { ...state.run, status: 'cancelled', elapsedMs } } };
    });
    remember(mine.source, mine.text, 'cancelled', elapsedMs, 0);
  }, [fetch, remember]);

  /** Drops the question about a write when the tab's text or parameters are no longer the ones it was asked about. */
  const withdraw = useCallback((tabId: string, text: string, parameters: string) => {
    setRuns((prev) => {
      const run = prev[tabId]?.run;
      if (run?.status === 'done' && run.outcome?.kind === 'confirmation' && (run.tabText !== text || run.tabParameters !== parameters)) return { ...prev, [tabId]: { ...prev[tabId], run: undefined } };
      return prev;
    });
  }, []);

  /** Drops the tab's run state (the question about a write was answered No). */
  const dismiss = useCallback((tabId: string) => {
    setRuns((prev) => (prev[tabId]?.run && prev[tabId].run!.status !== 'running' ? { ...prev, [tabId]: { ...prev[tabId], run: undefined } } : prev));
  }, []);

  /** Asks the server how it would run `text` (never runs it) and keeps the plan in the tab's state. */
  const explain = useCallback((tab: Tab, text: string) => {
    const { sources: all } = latest.current;
    const source = all.find((s) => s.name === tab.source);
    if (!source || !capabilitiesOf(source).explain || !text.trim()) return;
    const seq = (explainSeqs.current.get(tab.id) ?? 0) + 1;
    explainSeqs.current.set(tab.id, seq);
    if (text.length > MAX_QUERY_LENGTH) {
      patch(tab.id, (state) => ({ ...state, plan: { status: 'failed', message: QUERY_TOO_LONG_MESSAGE, code: 'query_too_long' } }));
      return;
    }
    patch(tab.id, (state) => ({ ...state, plan: { status: 'loading' } }));
    const rows = tab.parameters ?? [];
    const usesParameters = hasParameters(source);
    const explainRequest = buildRunRequest(text, rows, usesParameters, parameterStyleFor(source));
    void explainQuery(fetch, source.name, explainRequest.query, explainRequest.parameters, makeId(), undefined, explainRequest.parameterTypes).then((outcome) => {
      if (explainSeqs.current.get(tab.id) !== seq || outcome.kind === 'cancelled') return;
      const plan: PlanState = outcome.kind === 'ok'
        ? { status: 'ok', source: source.name, query: text, plan: outcome.data }
        : { status: 'failed', message: outcome.message, ...(outcome.kind === 'refused' ? { code: outcome.code } : {}) };
      patch(tab.id, (state) => ({ ...state, plan }));
    });
  }, [fetch, patch]);

  /** Hides the tab's plan. */
  const clearPlan = useCallback((tabId: string) => {
    explainSeqs.current.set(tabId, (explainSeqs.current.get(tabId) ?? 0) + 1);
    setRuns((prev) => (prev[tabId]?.plan ? { ...prev, [tabId]: { ...prev[tabId], plan: undefined } } : prev));
  }, []);

  /** A closed tab: its request is aborted without a word and its state dropped. */
  const forget = useCallback((tabId: string) => {
    live.current.get(tabId)?.controller.abort();
    live.current.delete(tabId);
    seqs.current.delete(tabId);
    explainSeqs.current.delete(tabId);
    setRuns((prev) => {
      if (!(tabId in prev)) return prev;
      const rest = { ...prev };
      delete rest[tabId];
      return rest;
    });
  }, []);

  return { runs, run, cancel, withdraw, dismiss, explain, clearPlan, forget };
}

/** The milliseconds a run has taken: the clock while it runs (read every 100 ms), the final time once it ended. */
export function useElapsed(run: RunState | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  const running = run?.status === 'running';
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [running, run?.seq]);
  if (!run) return 0;
  return running ? Math.max(0, now - run.startedAt) : run.elapsedMs;
}
