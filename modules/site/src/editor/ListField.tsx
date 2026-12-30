import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useI18n } from '../i18n';
import { BUTTON, CARD } from '../ui';
import FieldControl from './FieldControl';
import { rowFieldHidden, type FieldEnv } from './fieldEnv';
import { DEFAULT_MAX_ITEMS, addRow, duplicateRow, moveRow, removeRow, setRow, type AnyField } from './fieldValue';

type Row = Record<string, unknown>;

export interface ListFieldProps {
  siteId: string;
  idBase: string;
  path: string;
  labelPath: string;
  field: AnyField;
  label: string;
  value: unknown;
  errors?: ReadonlyMap<string, string>;
  onChange: (name: string, value: unknown) => void;
  disabled?: boolean;
  /** The block's settings and page (see FieldControl); the rows' fields read them, never the row's. */
  env?: FieldEnv;
  insertFrom?: string | null;
}

let counter = 0;
const newKey = () => `row-${++counter}`;

interface RowCardProps {
  rowKey: string;
  index: number;
  count: number;
  canDuplicate: boolean;
  row: Row;
  itemFields: AnyField[];
  siteId: string;
  idBase: string;
  path: string;
  labelPath: string;
  titleField: string | undefined;
  listName: string;
  env?: FieldEnv;
  insertFrom?: string | null;
  errors?: ReadonlyMap<string, string>;
  open: boolean;
  disabled?: boolean;
  onToggle: (key: string) => void;
  onMove: (index: number, step: -1 | 1) => void;
  onDuplicate: (index: number) => void;
  onRemove: (index: number) => void;
  onField: (index: number, name: string, value: unknown) => void;
}

const RowCard = memo(function RowCard(p: RowCardProps) {
  const { t } = useI18n();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: p.rowKey, disabled: p.disabled });
  const title = p.titleField && typeof p.row[p.titleField] === 'string' && (p.row[p.titleField] as string).trim() !== '' ? (p.row[p.titleField] as string) : t('site.form.list.item', { n: p.index + 1 });
  const rowPath = `${p.path}[${p.index}]`;
  let failing = false;
  if (p.errors) for (const key of p.errors.keys()) if (key.startsWith(`${rowPath}.`) || key === rowPath) failing = true;
  const { index, onField } = p;
  const change = useCallback((name: string, value: unknown) => onField(index, name, value), [index, onField]);
  const bodyId = `${p.idBase}-${rowPath}-body`;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined, transition }}
      className={`${CARD} ${isDragging ? 'opacity-70 shadow-lg relative z-10' : ''} ${failing ? 'border-error' : ''}`}
    >
      <div className="flex items-center gap-1 p-1.5">
        {!p.disabled && (
          <button ref={setActivatorNodeRef} type="button" aria-label={t('site.form.list.drag', { name: title })} className={`${BUTTON} cursor-grab touch-none px-2`} {...attributes} {...listeners}>
            <span aria-hidden>⠿</span>
          </button>
        )}
        <button
          type="button"
          aria-expanded={p.open}
          aria-controls={bodyId}
          aria-label={t(p.open ? 'site.form.list.hide' : 'site.form.list.show', { name: title })}
          onClick={() => p.onToggle(p.rowKey)}
          className="flex-1 min-w-0 text-left text-sm text-heading truncate px-2 py-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span aria-hidden className="text-subtle mr-1.5">{p.open ? '▾' : '▸'}</span>
          {title}
          {failing && <span className="ml-2 text-xs text-error">{t('site.form.list.hasErrors')}</span>}
        </button>
        {!p.disabled && (
          <div className="flex shrink-0 gap-1">
            <button type="button" className={BUTTON} disabled={p.index === 0} aria-label={t('site.form.list.moveUp', { name: title })} onClick={() => p.onMove(p.index, -1)}><span aria-hidden>↑</span></button>
            <button type="button" className={BUTTON} disabled={p.index === p.count - 1} aria-label={t('site.form.list.moveDown', { name: title })} onClick={() => p.onMove(p.index, 1)}><span aria-hidden>↓</span></button>
            <button type="button" className={BUTTON} disabled={!p.canDuplicate} aria-label={t('site.form.list.duplicate', { name: title })} onClick={() => p.onDuplicate(p.index)}><span aria-hidden>⧉</span></button>
            <button type="button" className={BUTTON} aria-label={t('site.form.list.remove', { name: title })} onClick={() => p.onRemove(p.index)}><span aria-hidden>✕</span></button>
          </div>
        )}
      </div>
      <div id={bodyId} hidden={!p.open} className="space-y-3 border-t border-border p-3">
        {p.open &&
          p.itemFields.filter(f => !(p.env && rowFieldHidden(p.env.blockType, p.listName, f.name, p.row))).map(f => {
            const fieldPath = `${rowPath}.${f.name}`;
            return (
              <FieldControl
                key={f.name}
                siteId={p.siteId}
                idBase={p.idBase}
                path={fieldPath}
                labelPath={`${p.labelPath}.${f.name}`}
                field={f}
                value={p.row[f.name]}
                error={p.errors?.get(fieldPath)}
                errors={f.type === 'list' ? p.errors : undefined}
                onChange={change}
                disabled={p.disabled}
                env={p.env}
                insertFrom={p.insertFrom}
              />
            );
          })}
      </div>
    </li>
  );
});

/** A list field: rows of `itemFields`, each a collapsible card (move, duplicate, remove, drag), 'Add' up to `maxItems`. */
function ListField({ siteId, idBase, path, labelPath, field, label, value, errors, onChange, disabled, env, insertFrom }: ListFieldProps) {
  const { t } = useI18n();
  const rows = Array.isArray(value) ? (value as Row[]) : [];
  const itemFields = (field.itemFields ?? []) as AnyField[];
  const max = field.maxItems ?? DEFAULT_MAX_ITEMS;
  const [storedKeys, setKeys] = useState<string[]>(() => rows.map(newKey));
  // Rows added or removed from outside (undo, another edit) get or lose keys; the others keep theirs
  const keys = storedKeys.length === rows.length ? storedKeys : [...storedKeys, ...rows.slice(storedKeys.length).map(newKey)].slice(0, rows.length);
  if (keys !== storedKeys) setKeys(keys);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const rowsRef = useRef(rows);
  const keysRef = useRef(keys);
  useEffect(() => {
    rowsRef.current = rows;
    keysRef.current = keys;
  });
  const name = field.name;
  const emit = useCallback((next: Row[]) => onChange(name, next.length === 0 && !field.required ? [] : next), [onChange, name, field.required]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const onField = useCallback((index: number, fieldName: string, v: unknown) => emit(setRow(rowsRef.current, index, { [fieldName]: v })), [emit]);
  const onMove = useCallback((index: number, step: -1 | 1) => {
    setKeys(k => arrayMove(k, index, index + step));
    emit(moveRow(rowsRef.current, index, index + step));
  }, [emit]);
  const onDuplicate = useCallback((index: number) => {
    const key = newKey();
    setKeys(k => [...k.slice(0, index + 1), key, ...k.slice(index + 1)]);
    setOpen(o => ({ ...o, [key]: true }));
    emit(duplicateRow(rowsRef.current, index));
  }, [emit]);
  const onRemove = useCallback((index: number) => {
    setKeys(k => k.filter((_, i) => i !== index));
    emit(removeRow(rowsRef.current, index));
  }, [emit]);
  const onToggle = useCallback((key: string) => setOpen(o => ({ ...o, [key]: !(o[key] ?? rowsRef.current.length <= 2) })), []);
  const onAdd = () => {
    const key = newKey();
    setKeys(k => [...k, key]);
    setOpen(o => ({ ...o, [key]: true }));
    emit(addRow(rowsRef.current, itemFields));
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = keysRef.current.indexOf(String(active.id));
    const to = keysRef.current.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    setKeys(k => arrayMove(k, from, to));
    emit(moveRow(rowsRef.current, from, to));
  };

  const listId = `${idBase}-${path}`;
  return (
    <div role="group" aria-labelledby={`${listId}-label`} className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span id={`${listId}-label`} className="text-muted">
          {label}
          {field.required ? <span aria-hidden> *</span> : null}
        </span>
        <span className="text-subtle">{t('site.form.list.count', { count: rows.length, max })}</span>
      </div>
      {rows.length === 0 ? (
        <p className="text-subtle border border-dashed border-border rounded-lg p-3">{t('site.form.list.empty')}</p>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={keys} strategy={verticalListSortingStrategy}>
            <ol className="space-y-2">
              {rows.map((row, index) => {
                const key = keys[index];
                return (
                  <RowCard
                    key={key}
                    rowKey={key}
                    index={index}
                    count={rows.length}
                    canDuplicate={rows.length < max}
                    row={row}
                    itemFields={itemFields}
                    siteId={siteId}
                    idBase={idBase}
                    path={path}
                    labelPath={labelPath}
                    titleField={field.itemLabel}
                    listName={field.name}
                    env={env}
                    insertFrom={insertFrom}
                    errors={errors}
                    open={open[key] ?? rows.length <= 2}
                    disabled={disabled}
                    onToggle={onToggle}
                    onMove={onMove}
                    onDuplicate={onDuplicate}
                    onRemove={onRemove}
                    onField={onField}
                  />
                );
              })}
            </ol>
          </SortableContext>
        </DndContext>
      )}
      {!disabled && (
        <div className="flex items-center gap-2">
          <button type="button" className={BUTTON} disabled={rows.length >= max} aria-label={t('site.form.list.addTo', { list: label })} onClick={onAdd}>
            {t('site.form.list.add')}
          </button>
          {rows.length >= max && <span className="text-subtle">{t('site.form.list.limit')}</span>}
        </div>
      )}
    </div>
  );
}

export default memo(ListField);
