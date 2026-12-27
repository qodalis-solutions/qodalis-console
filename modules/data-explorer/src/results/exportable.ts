import type { DataExplorerResultSet } from '../api';
import type { RunState } from '../run/useRun';
import type { DataExplorerSource } from '../api';
import { parameterStyleFor, sqlDialectFor } from '../capabilities';
import { statementsOf } from '../editor/statements';
import type { WireParameterType } from '../api';
import { toWireQuery } from '../parameters';
import { modelOf } from './gridModel';

/**
 * The query an export of `set` sends: the text the run sent (the tab's text, the selection or the statement that was run),
 * never the label of a result set (Elasticsearch calls its sets `hits` and `aggregations`). Only a SQL source whose run held
 * several statements exports one set by its own statement, and only when that statement is one of the statements of the text.
 */
function exportText(run: RunState, set: DataExplorerResultSet, source: SourceLike | undefined): string {
  const text = run.request.text;
  const statement = set.statement?.trim();
  if (!statement || !source || source.language.toLowerCase() !== 'sql') return text;
  const dialect = sqlDialectFor(source);
  const own = [...statementsOf(text, dialect), ...statementsOf(toWireQuery(text, parameterStyleFor(source)), dialect)];
  return own.includes(statement) ? statement : text;
}

type SourceLike = Pick<DataExplorerSource, 'language' | 'name'> & Partial<Pick<DataExplorerSource, 'description' | 'dialect' | 'templates'>>;

/**
 * What an export of one result set of a run sends, or undefined when the page may not offer Export for it. Export asks the
 * server to run the statement again, so it is offered only for what is a read as far as the page can know: never for a run
 * that was sent with `confirmed: true` (a write the person confirmed would run a second time), never for a set that
 * reports `affectedRows` or has no columns, and never while the run's outcome is a question about a write or a failure.
 * The query is the run's own text (see `exportText`).
 */
export function exportRequestOf(run: RunState, set: DataExplorerResultSet, source?: SourceLike): { query: string; parameters?: Record<string, unknown>; parameterTypes?: Record<string, WireParameterType> } | undefined {
  if (run.outcome?.kind !== 'rows' || run.request.confirmed) return undefined;
  if (set.affectedRows !== undefined || modelOf(set).columns.length === 0) return undefined;
  return { query: exportText(run, set, source), ...(run.request.parameters ? { parameters: run.request.parameters, ...(run.request.parameterTypes ? { parameterTypes: run.request.parameterTypes } : {}) } : {}) };
}
