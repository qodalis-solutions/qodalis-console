import { useState } from 'react';
import { useI18n } from '../../i18n';
import type { ConfigEntry, ConfigItemField, ConfigItems, ConfigValue } from '../../types';
import ConfigInput from './ConfigInput';
import { itemsToRows, rowsToValue, validateCell, type Edit } from './configValue';

type Row = Record<string, unknown>;

const BUTTON = 'px-2 py-1 text-xs rounded-md bg-control hover:bg-control-hover text-text disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

const signature = (value: ConfigValue) => JSON.stringify(value ?? null);

/** A field's starting value in a new row. */
function startValue(field: ConfigItemField): unknown {
  if (field.default !== undefined && field.default !== null) return field.default;
  return field.type === 'boolean' ? false : '';
}

/** A row's field as a setting entry, so the cell is the same input a setting of that type gets. */
function cellEntry(field: ConfigItemField, cell: unknown): ConfigEntry {
  return {
    key: field.key,
    label: field.label || field.key,
    description: '',
    type: field.type,
    value: (cell ?? startValue(field)) as ConfigValue,
    default: (field.default ?? null) as ConfigValue,
    source: 'default',
    mutable: true,
    requiresRestart: false,
    sensitive: false,
    validation: field.validation,
    placeholder: field.placeholder,
    unit: field.unit,
    choices: field.choices,
    connection: field.connection,
  };
}

/** Empty optional cells are left out of the stored row. */
function clean(items: ConfigItems, row: Row): Row {
  const out: Row = {};
  for (const field of items.fields) {
    const cell = row[field.key];
    const empty = cell === undefined || cell === '' || cell === null;
    if (empty && field.key !== items.keyField && !field.validation?.required) continue;
    out[field.key] = field.type === 'number' && typeof cell === 'string' && cell.trim() !== '' && Number.isFinite(Number(cell)) ? Number(cell) : (cell ?? '');
  }
  return out;
}

export interface ItemsEditorProps {
  id: string;
  items: ConfigItems;
  value: ConfigValue;
  onChange: (value: ConfigValue) => void;
  disabled: boolean;
}

/**
 * A `json` setting as rows (an array of objects, or with `keyField` an object keyed by that field): add, remove and
 * reorder, one input per field with the field's own validation. The stored JSON keeps its shape.
 */
export default function ItemsEditor({ id, items, value, onChange, disabled }: ItemsEditorProps) {
  const { t } = useI18n();
  // The rows are the editor's own while typing (a repeated key must not swallow a row); they follow the value when it
  // changes from outside (Undo, a reload)
  const [state, setState] = useState(() => ({ rows: itemsToRows(items, value), emitted: signature(value) }));
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  let rows = state.rows;
  if (signature(value) !== state.emitted) {
    rows = itemsToRows(items, value);
    setState({ rows, emitted: signature(value) });
  }

  function commit(next: Row[]) {
    const emitted = rowsToValue(items, next.map(row => clean(items, row)));
    setState({ rows: next, emitted: signature(emitted) });
    onChange(emitted);
  }

  function setCell(index: number, field: ConfigItemField, edit: Edit | undefined) {
    if (!edit || edit.kind === 'reset') return;
    // What was typed stays as typed (a number half written is still text); it becomes a number when the rows are emitted
    const cell: unknown = edit.kind === 'value' ? edit.value : edit.draft;
    setTouched(prev => new Set(prev).add(`${index}.${field.key}`));
    commit(rows.map((row, i) => (i === index ? { ...row, [field.key]: cell } : row)));
  }

  function move(index: number, by: -1 | 1) {
    const next = [...rows];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    setTouched(new Set());
    commit(next);
  }

  return (
    <div id={id} className="space-y-2 max-w-3xl">
      {rows.length === 0 && <p className="text-xs text-subtle">{t('config.itemsEmpty')}</p>}
      <ol className="space-y-2">
        {rows.map((row, index) => (
          <li key={index} className="rounded-lg border border-border bg-control p-3 space-y-2" data-row={index}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted mr-auto">{t('config.itemsRow', { n: index + 1 })}</span>
              <button type="button" className={BUTTON} disabled={disabled || index === 0} onClick={() => move(index, -1)} aria-label={t('config.itemsUp', { n: index + 1 })} title={t('config.itemsUp', { n: index + 1 })}>↑</button>
              <button type="button" className={BUTTON} disabled={disabled || index === rows.length - 1} onClick={() => move(index, 1)} aria-label={t('config.itemsDown', { n: index + 1 })} title={t('config.itemsDown', { n: index + 1 })}>↓</button>
              <button type="button" className={`${BUTTON} hover:bg-error/15 text-error`} disabled={disabled} onClick={() => { setTouched(new Set()); commit(rows.filter((_, i) => i !== index)); }} aria-label={t('config.itemsRemove', { n: index + 1 })} title={t('config.itemsRemove', { n: index + 1 })}>×</button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {items.fields.map(field => {
                const cellId = `${id}-r${index}-${field.key}`;
                const cell = row[field.key];
                const problem = validateCell(field, cell ?? '');
                const shown = problem && (touched.has(`${index}.${field.key}`) || (cell !== undefined && cell !== ''));
                const message = shown && problem ? t(problem.key, problem.params) : undefined;
                return (
                  <div key={field.key} className="space-y-1 min-w-0">
                    <label htmlFor={cellId} className="block text-xs text-muted">
                      {field.label || field.key}
                      {field.validation?.required && <span aria-hidden> *</span>}
                    </label>
                    <ConfigInput id={cellId} entry={cellEntry(field, cell)} edit={undefined} onEdit={edit => setCell(index, field, edit)} disabled={disabled} error={message} />
                    {message && <div role="alert" className="text-xs text-error">{message}</div>}
                  </div>
                );
              })}
            </div>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className={BUTTON}
        disabled={disabled}
        onClick={() => commit([...rows, Object.fromEntries(items.fields.map(f => [f.key, startValue(f)]))])}
      >
        + {t('config.itemsAdd')}
      </button>
    </div>
  );
}
