import { useState, type ReactNode } from 'react';
import { detectSqlDialect, type SqlDialectName } from '@qodalis/console-kit';
import type { DataExplorerSource } from '../api';
import { kindOf } from '../capabilities';
import CopyMenu, { type CopyScope } from './CopyMenu';
import { INSERT_PLACEHOLDER_TABLE, type CopyTable } from './copy';
import type { RowsModel } from './gridModel';
import RecordPanel from './RecordPanel';

/**
 * What the rows of a grid have in common wherever they come from (a run's result set, an object tab's page): the
 * selected row, the copy scopes and SQL INSERT (a relational source), and the record view that steps through `rows`.
 */
export function useRowsView({ source, model, rows, table = INSERT_PLACEHOLDER_TABLE, quoted = false }: {
  source: DataExplorerSource | undefined;
  model: Pick<RowsModel, 'columns' | 'types'>;
  /** The rows the record view steps through (after filter and sort). */
  rows: readonly unknown[][];
  /** The table SQL INSERT is written for. */
  table?: string;
  /** `table` is already written as the source's SQL takes it (quoted, a dot that is part of a name kept): it is not split at the dot. */
  quoted?: boolean;
}) {
  const [selected, setSelected] = useState<unknown[] | null>(null);
  const selectedAt = selected ? rows.indexOf(selected) : -1;
  const relational = source !== undefined && kindOf(source) === 'relational' && source.language.toLowerCase() === 'sql';
  const dialect: SqlDialectName = relational && source ? detectSqlDialect(source) : 'standard';
  const insert = relational ? { table, dialect, ...(quoted ? { quoted } : {}) } : undefined;
  const tableOf = (of: readonly (readonly unknown[])[]): CopyTable => ({ columns: model.columns, types: model.types, rows: of });
  const hasSelection = selected !== null && selectedAt >= 0;
  /** The copy scopes: the selected row (when there is one) before `more`. */
  const scopes = (...more: CopyScope[]): CopyScope[] => [...(hasSelection ? [{ id: 'row' as const, table: tableOf([selected]) }] : []), ...more];
  /** Selects the row `delta` away; gives its position (undefined at either end). */
  const move = (delta: -1 | 1): number | undefined => {
    const at = selectedAt + delta;
    if (at < 0 || at >= rows.length) return undefined;
    setSelected(rows[at]);
    return at;
  };
  const recordPanel = (onMove: (delta: -1 | 1) => void = move): ReactNode => (
    <RecordPanel
      open={hasSelection}
      onClose={() => setSelected(null)}
      columns={model.columns}
      types={model.types}
      row={selectedAt >= 0 ? rows[selectedAt] : undefined}
      position={selectedAt + 1}
      total={rows.length}
      onMove={onMove}
      copy={hasSelection ? <CopyMenu scopes={scopes()} insert={insert} /> : undefined}
    />
  );
  return { selected, setSelected, selectedAt, insert, tableOf, scopes, move, recordPanel };
}
