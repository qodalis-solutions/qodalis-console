import { useMemo } from 'react';
import { Select, Checkbox } from '@qodalis/console-kit';
import { BUCKETS, OPERATORS, type ReportParameter, type ReportQueryColumn, type ReportQueryCondition, type ReportQueryModel, type SchemaTable } from './api';
import { useI18n, type MessageKey } from './i18n';
import { literalText, moveItem, nextAlias, outputNames, parameterRefs, parseList, parseLiteral, splitTable, tableKey } from './reportsView';
import { BUTTON, INPUT } from './ui';

const AGGREGATES = ['count', 'countDistinct', 'sum', 'avg', 'min', 'max'] as const;
const NO_VALUE = new Set(['isNull', 'isNotNull']);

interface Props {
  model: ReportQueryModel;
  onChange: (model: ReportQueryModel) => void;
  tables: SchemaTable[];
  parameters: ReportParameter[];
}

/** A pick list where the empty choice is allowed (`''`), as a compact select. */
function Pick({ label, value, options, onChange, placeholder, searchable, width = 'auto' }: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  placeholder?: string;
  searchable?: boolean;
  width?: 'auto' | 'full';
}) {
  return (
    <Select<string>
      label={label}
      size="md"
      width={width}
      searchable={searchable}
      placeholder={placeholder ?? label}
      value={value || null}
      onChange={onChange}
      onClear={() => onChange('')}
      options={options}
    />
  );
}

/**
 * The visual query builder: tables with joins, columns (aggregate and date bucket), conditions (a value or a report
 * parameter), order and limit. Columns are written `alias.column` (the base table is `t0`); the server compiles it.
 */
export default function VisualQueryEditor({ model, onChange, tables, parameters }: Props) {
  const { t } = useI18n();
  const tableByKey = useMemo(() => new Map(tables.map(tb => [tb.name, tb])), [tables]);
  const tableOptions = useMemo(() => tables.map(tb => ({ value: tb.name, label: tb.name })), [tables]);
  const used = [{ alias: model.from.alias ?? 't0', table: tableKey(model.from) }, ...(model.joins ?? []).map(j => ({ alias: j.alias, table: tableKey(j) }))];
  const refs = used.flatMap(u => (tableByKey.get(u.table)?.columns ?? []).map(c => ({ value: `${u.alias}.${c.name}`, label: `${u.alias}.${c.name}` })));
  const outputs = outputNames(model);
  const orderOptions = [...outputs.map(o => ({ value: o, label: o })), ...refs.filter(r => !outputs.includes(r.value))];
  const paramRefs = parameterRefs(parameters);
  const patch = (p: Partial<ReportQueryModel>) => onChange({ ...model, ...p });

  const setColumn = (i: number, p: Partial<ReportQueryColumn>) => patch({ columns: model.columns.map((c, k) => (k === i ? { ...c, ...p } : c)) });
  const where = model.where ?? [];
  const setWhere = (i: number, p: Partial<ReportQueryCondition>) => patch({ where: where.map((c, k) => (k === i ? { ...c, ...p } : c)) });
  const joins = model.joins ?? [];
  const orderBy = model.orderBy ?? [];

  return (
    <div className="space-y-4">
      <section className="space-y-2" aria-label={t('reports.visual.tables')}>
        <h4 className="text-xs font-medium text-heading">{t('reports.visual.tables')}</h4>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted">{t('reports.visual.from')}</span>
          <Pick label={t('reports.visual.table')} value={tableKey(model.from)} searchable width="full" options={tableOptions} onChange={v => patch({ from: { ...splitTable(v), alias: model.from.alias ?? 't0' }, columns: [], where: [], orderBy: [], joins: [] })} />
        </div>
        {joins.map((j, i) => (
          <div key={i} className="border border-border rounded-lg p-2 space-y-2" role="group" aria-label={t('reports.visual.joinN', { n: i + 1 })}>
            <div className="flex flex-wrap items-center gap-2">
              <Pick label={t('reports.visual.joinType')} value={j.type} options={[{ value: 'inner', label: t('reports.visual.join.inner') }, { value: 'left', label: t('reports.visual.join.left') }]} onChange={v => patch({ joins: joins.map((x, k) => (k === i ? { ...x, type: (v || 'inner') as 'inner' | 'left' } : x)) })} />
              <Pick label={t('reports.visual.table')} value={tableKey(j)} searchable options={tableOptions} onChange={v => patch({ joins: joins.map((x, k) => (k === i ? { ...x, ...splitTable(v), on: [{ left: '', right: '' }] } : x)) })} />
              <span className="text-xs font-mono text-subtle">{j.alias}</span>
              <button type="button" className={BUTTON} onClick={() => patch({ joins: joins.filter((_, k) => k !== i) })}>{t('reports.builder.remove')}</button>
            </div>
            {j.on.map((o, k) => (
              <div key={k} className="flex flex-wrap items-center gap-2 pl-2">
                <span className="text-xs text-muted">{t('reports.visual.on')}</span>
                <Pick label={t('reports.visual.leftColumn')} value={o.left} searchable options={refs.filter(r => !r.value.startsWith(`${j.alias}.`))} onChange={v => patch({ joins: joins.map((x, m) => (m === i ? { ...x, on: x.on.map((y, n) => (n === k ? { ...y, left: v } : y)) } : x)) })} />
                <span aria-hidden>=</span>
                <Pick label={t('reports.visual.rightColumn')} value={o.right} searchable options={refs.filter(r => r.value.startsWith(`${j.alias}.`))} onChange={v => patch({ joins: joins.map((x, m) => (m === i ? { ...x, on: x.on.map((y, n) => (n === k ? { ...y, right: v } : y)) } : x)) })} />
              </div>
            ))}
          </div>
        ))}
        {model.from.table && (
          <button type="button" className={BUTTON} onClick={() => patch({ joins: [...joins, { table: '', alias: nextAlias(model), type: 'inner', on: [{ left: '', right: '' }] }] })}>{t('reports.visual.addJoin')}</button>
        )}
      </section>

      <section className="space-y-2" aria-label={t('reports.visual.columns')}>
        <h4 className="text-xs font-medium text-heading">{t('reports.visual.columns')}</h4>
        {model.columns.map((c, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2" role="group" aria-label={t('reports.visual.columnN', { n: i + 1 })}>
            <Pick label={t('reports.visual.column')} value={c.column} searchable options={[...(c.aggregate === 'count' ? [{ value: '*', label: '*' }] : []), ...refs]} onChange={v => setColumn(i, { column: v })} />
            <Pick label={t('reports.visual.aggregate')} value={c.aggregate ?? ''} options={AGGREGATES.map(a => ({ value: a, label: t(`reports.visual.agg.${a}` as MessageKey) }))} onChange={v => setColumn(i, { aggregate: (v || undefined) as ReportQueryColumn['aggregate'], ...(v ? { bucket: undefined } : {}) })} />
            <Pick label={t('reports.visual.bucket')} value={c.bucket ?? ''} options={BUCKETS.map(b => ({ value: b, label: t(`reports.bucket.${b}` as MessageKey) }))} onChange={v => setColumn(i, { bucket: (v || undefined) as ReportQueryColumn['bucket'] })} />
            <input aria-label={t('reports.visual.as')} placeholder={t('reports.visual.as')} value={c.as ?? ''} onChange={e => setColumn(i, { as: e.target.value || undefined })} className={`${INPUT} w-36`} />
            <button type="button" className={BUTTON} aria-label={t('reports.visual.removeColumn', { n: i + 1 })} onClick={() => patch({ columns: model.columns.filter((_, k) => k !== i) })}>✕</button>
          </div>
        ))}
        {model.from.table && <button type="button" className={BUTTON} onClick={() => patch({ columns: [...model.columns, { column: '' }] })}>{t('reports.visual.addColumn')}</button>}
      </section>

      <section className="space-y-2" aria-label={t('reports.visual.filters')}>
        <h4 className="text-xs font-medium text-heading">{t('reports.visual.filters')}</h4>
        {where.map((c, i) => {
          const range = c.op === 'inRange';
          const between = c.op === 'between';
          const list = c.op === 'in' || c.op === 'notIn';
          const isParam = (v: unknown): v is { param: string } => !!v && typeof v === 'object' && !Array.isArray(v) && 'param' in (v as object);
          const paramValue = isParam(c.value) ? c.value.param : '';
          const paramGiven = (v: unknown) => isParam(v);
          return (
            <div key={i} className="flex flex-wrap items-center gap-2" role="group" aria-label={t('reports.visual.filterN', { n: i + 1 })}>
              <Pick label={t('reports.visual.column')} value={c.column} searchable options={refs} onChange={v => setWhere(i, { column: v })} />
              <Pick label={t('reports.visual.operator')} value={c.op} options={OPERATORS.map(op => ({ value: op, label: t(`reports.visual.op.${op}` as MessageKey) }))} onChange={v => setWhere(i, { op: (v || '=') as ReportQueryCondition['op'], value: undefined })} />
              {!NO_VALUE.has(c.op) && (range || paramGiven(c.value)) && (
                <Pick label={t('reports.visual.parameter')} value={paramValue} options={paramRefs.filter(r => (range ? r.range : true)).map(r => ({ value: r.ref, label: r.ref }))} onChange={v => setWhere(i, { value: v ? { param: v } : undefined })} />
              )}
              {!NO_VALUE.has(c.op) && !range && !paramGiven(c.value) && (between ? (
                <>
                  <input aria-label={t('reports.visual.low')} placeholder={t('reports.visual.low')} value={Array.isArray(c.value) ? literalText(c.value[0]) : ''} onChange={e => setWhere(i, { value: [parseLiteral(e.target.value), Array.isArray(c.value) ? c.value[1] : ''] })} className={`${INPUT} w-28`} />
                  <input aria-label={t('reports.visual.high')} placeholder={t('reports.visual.high')} value={Array.isArray(c.value) ? literalText(c.value[1]) : ''} onChange={e => setWhere(i, { value: [Array.isArray(c.value) ? c.value[0] : '', parseLiteral(e.target.value)] })} className={`${INPUT} w-28`} />
                </>
              ) : (
                <input aria-label={t('reports.visual.value')} placeholder={list ? t('reports.visual.listHint') : t('reports.visual.value')} value={list ? (Array.isArray(c.value) ? c.value.join(', ') : literalText(c.value)) : literalText(c.value)} onChange={e => setWhere(i, { value: list ? parseList(e.target.value) : parseLiteral(e.target.value) })} className={`${INPUT} w-40`} />
              ))}
              {!NO_VALUE.has(c.op) && !range && paramRefs.length > 0 && (
                <Checkbox label={t('reports.visual.useParameter')} checked={paramGiven(c.value)} onChange={on => setWhere(i, { value: on ? { param: paramRefs[0].ref } : undefined })} disabled={between} />
              )}
              <button type="button" className={BUTTON} aria-label={t('reports.visual.removeFilter', { n: i + 1 })} onClick={() => patch({ where: where.filter((_, k) => k !== i) })}>✕</button>
            </div>
          );
        })}
        {model.from.table && <button type="button" className={BUTTON} onClick={() => patch({ where: [...where, { column: '', op: '=' }] })}>{t('reports.visual.addFilter')}</button>}
      </section>

      <section className="space-y-2" aria-label={t('reports.visual.order')}>
        <h4 className="text-xs font-medium text-heading">{t('reports.visual.order')}</h4>
        {orderBy.map((o, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2" role="group" aria-label={t('reports.visual.orderN', { n: i + 1 })}>
            <Pick label={t('reports.visual.column')} value={o.column} searchable options={orderOptions} onChange={v => patch({ orderBy: orderBy.map((x, k) => (k === i ? { ...x, column: v } : x)) })} />
            <Checkbox label={t('reports.visual.desc')} checked={!!o.desc} onChange={desc => patch({ orderBy: orderBy.map((x, k) => (k === i ? { ...x, desc } : x)) })} />
            <button type="button" className={BUTTON} disabled={i === 0} aria-label={t('reports.builder.moveUp')} onClick={() => patch({ orderBy: moveItem(orderBy, i, i - 1) })}>↑</button>
            <button type="button" className={BUTTON} aria-label={t('reports.visual.removeOrder', { n: i + 1 })} onClick={() => patch({ orderBy: orderBy.filter((_, k) => k !== i) })}>✕</button>
          </div>
        ))}
        {model.from.table && <button type="button" className={BUTTON} onClick={() => patch({ orderBy: [...orderBy, { column: '' }] })}>{t('reports.visual.addOrder')}</button>}
        <label className="flex items-center gap-2 text-xs text-muted">
          {t('reports.visual.limit')}
          <input type="number" min={1} value={model.limit ?? ''} onChange={e => patch({ limit: e.target.value === '' ? undefined : Number(e.target.value) })} className={`${INPUT} w-28`} />
        </label>
      </section>
    </div>
  );
}
