import { useId } from 'react';
import { MultiSelect, Select, type ReportFormat, Checkbox } from '@qodalis/console-kit';
import { BUCKETS, type Aggregate, type BlockType, type ReportBlock, type ReportChartDef, type ReportChartSeriesDef, type ReportDefinition, type StatAggregate } from './api';
import { useI18n, type MessageKey } from './i18n';
import { moveItem, newBlock, withChartKind, type DefinitionProblem } from './reportsView';
import { BUTTON, Field, INPUT, TEXTAREA } from './ui';

const BLOCK_TYPES: BlockType[] = ['stat', 'chart', 'table', 'text'];
const CHART_KINDS: ReportChartDef['kind'][] = ['line', 'area', 'bar', 'donut', 'scatter', 'combo'];
const AGGREGATES: Aggregate[] = ['sum', 'avg', 'count', 'min', 'max'];
const STAT_AGGREGATES: StatAggregate[] = ['sum', 'avg', 'count', 'min', 'max', 'first', 'last'];
const Y_FORMATS: ReportFormat[] = ['number', 'currency', 'percent', 'duration', 'bytes'];
const STAT_FORMATS: ReportFormat[] = ['number', 'currency', 'percent', 'duration', 'bytes'];

/** A column name: picked from the dataset's known columns (its preview or its visual query) or typed. */
function ColumnInput({ label, value, columns, onChange, error, className = '' }: { label: string; value: string; columns: string[]; onChange: (v: string) => void; error?: string | null; className?: string }) {
  const id = useId();
  return (
    <Field id={id} label={label} error={error} className={className}>
      <input id={id} list={`${id}-list`} value={value} onChange={e => onChange(e.target.value)} aria-invalid={!!error} className={`${INPUT} font-mono`} />
      <datalist id={`${id}-list`}>{columns.map(c => <option key={c} value={c} />)}</datalist>
    </Field>
  );
}

function Opt<V extends string>({ label, value, options, onChange, placeholder }: { label: string; value: V | undefined; options: { value: V; label: string }[]; onChange: (v: V | undefined) => void; placeholder?: string }) {
  return (
    <div className="text-xs space-y-1">
      <span className="block text-muted">{label}</span>
      <Select<V> label={label} size="md" width="auto" placeholder={placeholder ?? '—'} value={value ?? null} onChange={onChange} onClear={() => onChange(undefined)} options={options} />
    </div>
  );
}

function ChartForm({ chart, columns, onChange, problems }: { chart: ReportChartDef; columns: string[]; onChange: (c: ReportChartDef) => void; problems: { x: string | null; series: string | null } }) {
  const { t } = useI18n();
  const combo = chart.kind === 'combo';
  const setSeries = (i: number, patch: Partial<ReportChartSeriesDef>) => onChange({ ...chart, series: chart.series.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="text-xs space-y-1">
          <span className="block text-muted">{t('reports.chart.kind')}</span>
          <Select<string> label={t('reports.chart.kind')} size="md" width="auto" value={chart.kind} onChange={k => onChange(withChartKind(chart, k as ReportChartDef['kind']))} options={CHART_KINDS.map(k => ({ value: k, label: t(`reports.chart.kind.${k}` as MessageKey) }))} />
        </div>
        <ColumnInput label={t('reports.chart.x')} value={chart.x} columns={columns} onChange={x => onChange({ ...chart, x })} error={problems.x} className="w-44" />
        <Opt<string> label={t('reports.chart.bucket')} value={chart.bucket} options={BUCKETS.map(b => ({ value: b, label: t(`reports.bucket.${b}` as MessageKey) }))} onChange={bucket => onChange({ ...chart, bucket: bucket as ReportChartDef['bucket'] })} />
        {chart.kind !== 'donut' && chart.kind !== 'scatter' && <ColumnInput label={t('reports.chart.splitBy')} value={chart.splitBy ?? ''} columns={columns} onChange={v => onChange({ ...chart, splitBy: v || undefined })} className="w-40" />}
        {(chart.kind === 'bar' || chart.kind === 'donut') && (
          <Field id="chart-limit" label={t('reports.chart.limit')} className="w-24">
            <input id="chart-limit" type="number" min={1} value={chart.limit ?? ''} onChange={e => onChange({ ...chart, limit: e.target.value === '' ? undefined : Number(e.target.value) })} className={INPUT} />
          </Field>
        )}
      </div>
      <div className="space-y-2">
        <span className="block text-xs text-muted">{t('reports.chart.series')}</span>
        {chart.series.map((s, i) => (
          <div key={i} className="flex flex-wrap items-end gap-2" role="group" aria-label={t('reports.chart.seriesN', { n: i + 1 })}>
            <ColumnInput label={t('reports.chart.column')} value={s.column} columns={columns} onChange={column => setSeries(i, { column })} className="w-40" />
            <Opt<string> label={t('reports.chart.aggregate')} value={s.aggregate} options={AGGREGATES.map(a => ({ value: a, label: t(`reports.agg.${a}` as MessageKey) }))} onChange={a => setSeries(i, { aggregate: a as Aggregate | undefined })} />
            <Field id={`sl-${i}`} label={t('reports.chart.seriesLabel')} className="w-36">
              <input id={`sl-${i}`} value={s.label ?? ''} onChange={e => setSeries(i, { label: e.target.value || undefined })} className={INPUT} />
            </Field>
            {combo && <Opt<string> label={t('reports.chart.seriesKind')} value={s.kind} placeholder={t('reports.chart.kind.bar')} options={[{ value: 'bar', label: t('reports.chart.kind.bar') }, { value: 'line', label: t('reports.chart.kind.line') }]} onChange={k => setSeries(i, { kind: k as 'bar' | 'line' | undefined })} />}
            {combo && <Opt<string> label={t('reports.chart.axis')} value={s.axis} placeholder={t('reports.chart.axis.left')} options={[{ value: 'left', label: t('reports.chart.axis.left') }, { value: 'right', label: t('reports.chart.axis.right') }]} onChange={a => setSeries(i, { axis: a as 'left' | 'right' | undefined })} />}
            <button type="button" className={BUTTON} aria-label={t('reports.chart.removeSeries', { n: i + 1 })} disabled={chart.series.length === 1} onClick={() => onChange({ ...chart, series: chart.series.filter((_, k) => k !== i) })}>✕</button>
          </div>
        ))}
        {chart.kind !== 'donut' && <button type="button" className={BUTTON} onClick={() => onChange({ ...chart, series: [...chart.series, { column: '' }] })}>{t('reports.chart.addSeries')}</button>}
        {problems.series && <p role="alert" className="text-xs text-error">{problems.series}</p>}
      </div>
      <div className="flex flex-wrap items-end gap-4">
        {(chart.kind === 'bar' || chart.kind === 'area' || chart.kind === 'combo') && <Checkbox label={t('reports.chart.stacked')} checked={!!chart.stacked} onChange={stacked => onChange({ ...chart, stacked })} />}
        {chart.kind === 'bar' && <Checkbox label={t('reports.chart.horizontal')} checked={!!chart.horizontal} onChange={horizontal => onChange({ ...chart, horizontal })} />}
        <Checkbox label={t('reports.chart.percent')} checked={!!chart.percent} onChange={percent => onChange({ ...chart, percent })} />
        <Opt<string> label={t('reports.chart.yFormat')} value={chart.yFormat} options={Y_FORMATS.map(f => ({ value: f, label: t(`reports.format.${f}` as MessageKey) }))} onChange={f => onChange({ ...chart, yFormat: f as ReportFormat | undefined })} />
        {combo && <Opt<string> label={t('reports.chart.y2Format')} value={chart.y2Format} options={Y_FORMATS.map(f => ({ value: f, label: t(`reports.format.${f}` as MessageKey) }))} onChange={f => onChange({ ...chart, y2Format: f as ReportFormat | undefined })} />}
      </div>
    </div>
  );
}

/** The blocks of the report: type, dataset, width, title and the form of each type; move up/down to lay them out. */
export default function BlocksEditor({ draft, blocks, onChange, knownColumns, problems, text }: {
  draft: ReportDefinition;
  blocks: ReportBlock[];
  onChange: (next: ReportBlock[]) => void;
  /** Columns known for a dataset (from its preview or visual query). */
  knownColumns: (dataset: string) => string[];
  problems: DefinitionProblem[];
  text: (p: DefinitionProblem | undefined) => string | null;
}) {
  const { t } = useI18n();
  const datasets = draft.datasets.map(d => ({ value: d.id, label: d.id }));
  const set = (i: number, next: ReportBlock) => onChange(blocks.map((b, k) => (k === i ? next : b)));
  const at = (i: number, suffix: string) => text(problems.find(p => p.path === `blocks[${i}].${suffix}`));

  return (
    <div className="space-y-3">
      {blocks.length === 0 && <p className="text-xs text-subtle">{t('reports.builder.noBlocks')}</p>}
      {blocks.map((b, i) => {
        const columns = b.type === 'text' ? [] : knownColumns(b.dataset);
        return (
          <fieldset key={i} className="border border-border rounded-lg p-3 space-y-3" data-block-editor={b.id}>
            <legend className="px-1 text-xs text-muted">{t('reports.builder.blockN', { n: i + 1 })}</legend>
            <div className="flex flex-wrap items-end gap-3">
              <div className="text-xs space-y-1">
                <span className="block text-muted">{t('reports.block.type')}</span>
                <Select<string>
                  label={t('reports.block.type')}
                  size="md"
                  width="auto"
                  value={b.type}
                  onChange={type => {
                    const fresh = newBlock(type as BlockType, blocks.filter((_, k) => k !== i), b.type === 'text' ? (draft.datasets[0]?.id ?? '') : b.dataset);
                    set(i, { ...fresh, id: b.id, title: b.title, width: b.width ?? fresh.width } as ReportBlock);
                  }}
                  options={BLOCK_TYPES.map(type => ({ value: type, label: t(`reports.block.type.${type}` as MessageKey) }))}
                />
              </div>
              {b.type !== 'text' && (
                <div className="text-xs space-y-1">
                  <span className="block text-muted">{t('reports.block.dataset')}</span>
                  <Select<string> label={t('reports.block.dataset')} size="md" width="auto" placeholder={t('reports.block.pickDataset')} value={b.dataset || null} onChange={dataset => set(i, { ...b, dataset } as ReportBlock)} options={datasets} />
                  {at(i, 'dataset') && <p role="alert" className="text-error">{at(i, 'dataset')}</p>}
                </div>
              )}
              <Field id={`bw-${i}`} label={t('reports.block.width')} error={at(i, 'width')} className="w-24">
                <input id={`bw-${i}`} type="number" min={1} max={12} value={b.width ?? 12} onChange={e => set(i, { ...b, width: e.target.value === '' ? undefined : Number(e.target.value) })} className={INPUT} />
              </Field>
              <Field id={`bt-${i}`} label={t('reports.block.title')} className="w-56">
                <input id={`bt-${i}`} value={b.title ?? ''} onChange={e => set(i, { ...b, title: e.target.value || undefined })} className={INPUT} />
              </Field>
            </div>

            {b.type === 'stat' && (
              <div className="flex flex-wrap items-end gap-3">
                <ColumnInput label={t('reports.stat.value')} value={b.value} columns={columns} onChange={value => set(i, { ...b, value })} error={at(i, 'value')} className="w-44" />
                <Opt<string> label={t('reports.chart.aggregate')} value={b.aggregate} options={STAT_AGGREGATES.map(a => ({ value: a, label: t(`reports.agg.${a}` as MessageKey) }))} onChange={a => set(i, { ...b, aggregate: a as StatAggregate | undefined })} />
                <Field id={`sx-${i}`} label={t('reports.stat.label')} className="w-40">
                  <input id={`sx-${i}`} value={b.label ?? ''} onChange={e => set(i, { ...b, label: e.target.value || undefined })} className={INPUT} />
                </Field>
                <Opt<string> label={t('reports.stat.format')} value={b.format} options={STAT_FORMATS.map(f => ({ value: f, label: t(`reports.format.${f}` as MessageKey) }))} onChange={f => set(i, { ...b, format: f as ReportFormat | undefined })} />
                <Checkbox label={t('reports.stat.compare')} checked={b.compare === 'previous-period'} onChange={on => set(i, { ...b, compare: on ? 'previous-period' : undefined })} />
                <ColumnInput label={t('reports.stat.sparklineX')} value={b.sparkline?.x ?? ''} columns={columns} onChange={x => set(i, { ...b, sparkline: x ? { ...b.sparkline, x } : undefined })} className="w-40" />
              </div>
            )}

            {b.type === 'chart' && (
              <ChartForm chart={b.chart} columns={columns} onChange={chart => set(i, { ...b, chart })} problems={{ x: at(i, 'x'), series: at(i, 'series') }} />
            )}

            {b.type === 'table' && (
              <div className="flex flex-wrap items-end gap-3">
                <div className="text-xs space-y-1 min-w-[14rem]">
                  <span className="block text-muted">{t('reports.table.columns')}</span>
                  {columns.length > 0 ? (
                    <MultiSelect label={t('reports.table.columns')} size="md" width="full" options={columns.map(c => ({ value: c, label: c }))} value={b.columns ?? []} onChange={cols => set(i, { ...b, columns: cols.length ? cols : undefined })} clearable placeholder={t('reports.table.allColumns')} />
                  ) : (
                    <input aria-label={t('reports.table.columns')} placeholder={t('reports.table.columnsHint')} value={(b.columns ?? []).join(', ')} onChange={e => set(i, { ...b, columns: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })} className={`${INPUT} font-mono`} />
                  )}
                </div>
                <ColumnInput label={t('reports.table.sort')} value={b.sort?.column ?? ''} columns={columns} onChange={c => set(i, { ...b, sort: c ? { column: c, desc: b.sort?.desc } : undefined })} className="w-40" />
                {b.sort && <Checkbox label={t('reports.table.desc')} checked={!!b.sort.desc} onChange={desc => set(i, { ...b, sort: { ...b.sort!, desc } })} />}
                <div className="text-xs space-y-1 min-w-[12rem]">
                  <span className="block text-muted">{t('reports.table.totals')}</span>
                  <MultiSelect label={t('reports.table.totals')} size="md" width="full" options={columns.map(c => ({ value: c, label: c }))} value={b.totals ?? []} onChange={totals => set(i, { ...b, totals: totals.length ? totals : undefined })} clearable placeholder="—" />
                </div>
                <Field id={`ps-${i}`} label={t('reports.table.pageSize')} className="w-24">
                  <input id={`ps-${i}`} type="number" min={1} value={b.pageSize ?? ''} onChange={e => set(i, { ...b, pageSize: e.target.value === '' ? undefined : Number(e.target.value) })} className={INPUT} />
                </Field>
              </div>
            )}

            {b.type === 'text' && (
              <Field id={`md-${i}`} label={t('reports.text.markdown')} hint={t('reports.text.hint')} error={at(i, 'markdown')}>
                <textarea id={`md-${i}`} rows={5} value={b.markdown} onChange={e => set(i, { ...b, markdown: e.target.value })} aria-invalid={!!at(i, 'markdown')} className={TEXTAREA} />
              </Field>
            )}

            <div className="flex flex-wrap gap-2">
              <button type="button" className={BUTTON} disabled={i === 0} onClick={() => onChange(moveItem(blocks, i, i - 1))}>{t('reports.builder.moveUp')}</button>
              <button type="button" className={BUTTON} disabled={i === blocks.length - 1} onClick={() => onChange(moveItem(blocks, i, i + 1))}>{t('reports.builder.moveDown')}</button>
              <button type="button" className={BUTTON} onClick={() => onChange(blocks.filter((_, k) => k !== i))}>{t('reports.builder.remove')}</button>
            </div>
          </fieldset>
        );
      })}
      <div className="flex flex-wrap gap-2">
        {BLOCK_TYPES.map(type => (
          <button key={type} type="button" className={BUTTON} onClick={() => onChange([...blocks, newBlock(type, blocks, draft.datasets[0]?.id ?? '')])}>
            {t('reports.builder.addBlock', { type: t(`reports.block.type.${type}` as MessageKey) })}
          </button>
        ))}
      </div>
    </div>
  );
}
