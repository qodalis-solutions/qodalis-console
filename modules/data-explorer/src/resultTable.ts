import { quoteQualified, type SqlDialectName } from '@qodalis/console-kit';

/** A starting query for a table of the schema (SQL sources only), or null; quoted and limited as the dialect needs. */
export function tableQuery(language: string, table: string, dialect: SqlDialectName = 'standard'): string | null {
  if (language.toLowerCase() !== 'sql') return null;
  const name = dialect === 'standard'
    ? (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(table) ? table : `"${table.replace(/"/g, '""')}"`)
    : quoteQualified(table, dialect);
  return dialect === 'mssql' ? `SELECT TOP 100 * FROM ${name};` : `SELECT * FROM ${name} LIMIT 100;`;
}
