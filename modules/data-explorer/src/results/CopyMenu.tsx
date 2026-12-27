import { useState } from 'react';
import { DropdownMenu, MENU_SEPARATOR, copyText, useConsole, type DropdownMenuItem, type SqlDialectName } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { BUTTON } from '../ui';
import { formatRows, type CopyFormat, type CopyTable } from './copy';

/** What a copy covers: the selected row, the current page, or every loaded row (after filter and sort). */
export interface CopyScope {
  id: 'row' | 'page' | 'all';
  table: CopyTable;
}

export interface CopyMenuProps {
  scopes: readonly CopyScope[];
  /** Offers SQL INSERT (a relational source): the table the rows are written for and the dialect. */
  insert?: { table: string; dialect: SqlDialectName; quoted?: boolean };
}

const FORMAT_NAMES: Record<CopyFormat, string> = { tsv: 'TSV', csv: 'CSV', json: 'JSON', insert: 'SQL INSERT' };

/** A "Copy" menu: each scope (row, page, all loaded rows) as TSV, CSV, JSON and, for a relational source, SQL INSERT. */
export default function CopyMenu({ scopes, insert }: CopyMenuProps) {
  const { t } = useI18n();
  const { notify } = useConsole();
  // Cells that could run as formulas in a spreadsheet are written with a leading quote, unless the person asks for the raw text
  const [raw, setRaw] = useState(false);
  const formats: CopyFormat[] = insert ? ['tsv', 'csv', 'json', 'insert'] : ['tsv', 'csv', 'json'];
  const scopeLabel = { row: t('results.scopeRow'), page: t('results.scopePage'), all: t('results.scopeAll') };

  const copy = async (format: CopyFormat, scope: CopyScope) => {
    const ok = await copyText(formatRows(format, scope.table, insert, { raw }));
    if (ok) notify(t('results.copiedRows', { count: scope.table.rows.length }), 'success');
    else notify(t('results.copyFailed'), 'error');
  };

  const items = scopes.flatMap((scope, i): (DropdownMenuItem | typeof MENU_SEPARATOR)[] => [
    ...(i > 0 ? [MENU_SEPARATOR] : []),
    ...formats.map(format => ({
      key: `${scope.id}:${format}`,
      label: t('results.copyItem', { scope: scopeLabel[scope.id], format: FORMAT_NAMES[format] }),
      onSelect: () => void copy(format, scope),
    })),
  ]);
  items.push(MENU_SEPARATOR, {
    key: 'raw',
    label: t('results.copyRaw'),
    title: t('results.copyRawHint'),
    icon: raw ? <span aria-hidden>✓</span> : undefined,
    onSelect: () => setRaw(on => !on),
  });
  if (scopes.length === 0) return null;
  return <DropdownMenu items={items} buttonClassName={BUTTON}>{t('results.copy')}</DropdownMenu>;
}
