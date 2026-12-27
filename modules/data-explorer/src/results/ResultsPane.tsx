import { useEffect, useMemo, useRef } from 'react';
import { Tabs, tabId } from '@qodalis/console-kit';
import type { DataExplorerResultSet, DataExplorerSource } from '../api';
import { useI18n } from '../i18n';
import ConfirmWrites from '../run/ConfirmWrites';
import type { RunState, TabRunState } from '../run/useRun';
import { numericColumns, validChoice } from './chart';
import { exportRequestOf } from './exportable';
import ChartTab from './ChartTab';
import { modelOf } from './gridModel';
import MessagesTab from './MessagesTab';
import PlanView from './PlanView';
import ResultGrid from './ResultGrid';
import { isKnownRefusal } from './refusals';
import { AffectedState, CancelledState, ExecutedQuery, FailedState, IdleState, NoRowsState, RefusedState, RunningState } from './states';
import type { ChartChoice } from './chart';
import type { ResultsView, TabResultsUi } from './useResultsUi';

const VIEW_PREFIX = 'de-results';
const SET_PREFIX = 'de-sets';

export interface ResultsPaneProps {
  tabId: string;
  source: DataExplorerSource | undefined;
  state: TabRunState | undefined;
  /** What the pane remembers for this tab (see `useResultsUi`) and how it changes. */
  ui: TabResultsUi | undefined;
  onUi: (change: Partial<TabResultsUi>) => void;
  onUseQuery: (query: string) => void;
  /** "Run anyway" on a write confirmation. */
  onConfirm: (run: RunState) => void;
  /** "Cancel" on a write confirmation. */
  onDismiss: () => void;
  onHidePlan: () => void;
}

/** One result set: its rows in the grid, "No rows" with the columns, or the rows a write affected. */
function SetBody({ set, source, run, pagingPrefix, widths, onWidths }: {
  set: DataExplorerResultSet;
  source: DataExplorerSource | undefined;
  run: RunState;
  pagingPrefix: string;
  widths?: Record<string, number>;
  onWidths: (widths: Record<string, number>) => void;
}) {
  const model = useMemo(() => modelOf(set), [set]);
  if (model.rows.length === 0) {
    if (set.affectedRows !== undefined && model.columns.length === 0) return <AffectedState count={set.affectedRows} />;
    return <NoRowsState columns={model.columns} />;
  }
  return (
    <ResultGrid
      set={set}
      source={source}
      pagingPrefix={pagingPrefix}
      exportRequest={exportRequestOf(run, set, source)}
      widths={widths}
      onWidths={onWidths}
    />
  );
}

/**
 * The results area of a query tab: tabs Results (a sub-tab per result set when there are several), Messages, Plan (once
 * Explain was asked) and Chart (when the open result set has a numeric column and rows). Every state of the run has its
 * own text; what the area remembers per tab (open view, sets, column widths, chart choices) is the page's, via `ui`.
 */
export default function ResultsPane({ tabId: id, source, state, ui, onUi, onUseQuery, onConfirm, onDismiss, onHidePlan }: ResultsPaneProps) {
  const { t } = useI18n();
  const run = state?.run && source && state.run.source === source.name ? state.run : undefined;
  // A plan is shown only for the source it was made for (the tab may have moved to another one since)
  const plan = state?.plan && !(state.plan.status === 'ok' && source && state.plan.source !== source.name) ? state.plan : undefined;
  const outcome = run?.status === 'done' ? run.outcome : undefined;
  const sets: readonly DataExplorerResultSet[] = outcome?.kind === 'rows' ? outcome.results : outcome?.kind === 'failed' ? outcome.results ?? [] : [];
  const setIndex = Math.min(Math.max(0, ui?.set ?? 0), Math.max(0, sets.length - 1));
  const active = sets[setIndex];
  const model = useMemo(() => modelOf(active), [active]);
  const chartable = model.rows.length > 0 && numericColumns(model).length > 0;

  // A new run shows its Results; Explain shows its Plan
  const seen = useRef<Record<string, { seq?: number; explaining: boolean }>>({});
  useEffect(() => {
    const before = seen.current[id];
    const explaining = plan?.status === 'loading';
    seen.current[id] = { seq: run?.seq, explaining };
    if (!before) return;
    if (explaining && !before.explaining) onUi({ view: 'plan' });
    else if (run && run.seq !== before.seq) onUi({ view: 'results', set: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, run?.seq, plan?.status]);

  if (!run && !plan) return <IdleState />;

  const available: ResultsView[] = ['results', 'messages', ...(plan ? ['plan' as const] : []), ...(chartable ? ['chart' as const] : [])];
  const asked = ui?.view ?? 'results';
  const view = available.includes(asked) ? asked : 'results';
  const labels: Record<ResultsView, string> = { results: t('results.tabResults'), messages: t('results.tabMessages'), plan: t('results.tabPlan'), chart: t('results.tabChart') };

  const widthsOf = (index: number) => ui?.widths?.[String(index)];
  const choiceOf = (index: number): ChartChoice | undefined => ui?.chart?.[String(index)];

  let body;
  if (view === 'messages') {
    body = (
      <MessagesTab
        run={run}
        sets={sets}
        messages={outcome?.kind === 'rows' || outcome?.kind === 'failed' ? outcome.messages ?? [] : []}
        failure={outcome?.kind === 'failed' ? outcome.message : undefined}
        executedQuery={outcome?.kind === 'rows' ? outcome.result.executedQuery : outcome && outcome.kind !== 'confirmation' ? outcome.executedQuery : undefined}
        onUseQuery={onUseQuery}
      />
    );
  } else if (view === 'plan' && plan) {
    body = <PlanView plan={plan} onHide={onHidePlan} />;
  } else if (view === 'chart' && active) {
    body = <ChartTab key={setIndex} set={active} choice={validChoice(choiceOf(setIndex), model)} onChoice={choice => onUi({ chart: { ...ui?.chart, [String(setIndex)]: choice } })} />;
  } else {
    body = (
      <div className="flex flex-col h-full min-h-0 min-w-0">
        {sets.length > 1 && (
          <Tabs
            idPrefix={SET_PREFIX}
            label={t('results.setsLabel')}
            tabs={sets.map((set, i) => ({ id: String(i), label: t('results.setLabel', { n: i + 1, rows: t('dataExplorer.rows', { count: set.rowCount }) }) }))}
            active={String(setIndex)}
            onChange={next => onUi({ set: Number(next) })}
          />
        )}
        <div className="flex-1 min-h-0 overflow-auto flex flex-col" role={sets.length > 1 ? 'tabpanel' : undefined} aria-labelledby={sets.length > 1 ? tabId(SET_PREFIX, String(setIndex)) : undefined}>
          {!run && <IdleState />}
          {run?.status === 'running' && <RunningState run={run} />}
          {run?.status === 'cancelled' && <CancelledState cancel={run.cancel} />}
          {outcome?.kind === 'confirmation' && (
            <div className="p-3"><ConfirmWrites confirmation={outcome.confirmation} renewed={outcome.renewed} onConfirm={() => run && onConfirm(run)} onCancel={onDismiss} /></div>
          )}
          {outcome?.kind === 'refused' && (
            <div className="p-3 space-y-2">
              {outcome.executedQuery && <ExecutedQuery query={outcome.executedQuery} onUse={onUseQuery} />}
              {isKnownRefusal(outcome.code) ? <RefusedState code={outcome.code} message={outcome.message} /> : <FailedState message={outcome.message} />}
            </div>
          )}
          {outcome?.kind === 'failed' && (
            <div className="p-3 space-y-2">
              {outcome.executedQuery && <ExecutedQuery query={outcome.executedQuery} onUse={onUseQuery} />}
              <FailedState message={outcome.message} />
            </div>
          )}
          {outcome?.kind === 'rows' && outcome.result.executedQuery && (
            <div className="px-3 pt-3"><ExecutedQuery query={outcome.result.executedQuery} onUse={onUseQuery} /></div>
          )}
          {run && active && (
            <SetBody
              key={`${run.seq}:${setIndex}`}
              set={active}
              source={source}
              run={run}
              pagingPrefix={`rows-${id}-`}
              widths={widthsOf(setIndex)}
              onWidths={widths => onUi({ widths: { ...ui?.widths, [String(setIndex)]: widths } })}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-0 min-w-0">
      <Tabs
        idPrefix={VIEW_PREFIX}
        label={t('results.tabsLabel')}
        tabs={available.map(v => ({ id: v, label: labels[v] }))}
        active={view}
        onChange={next => onUi({ view: next as ResultsView })}
      />
      <div role="tabpanel" aria-labelledby={tabId(VIEW_PREFIX, view)} className="flex-1 min-h-0 overflow-auto">
        {body}
      </div>
    </div>
  );
}
