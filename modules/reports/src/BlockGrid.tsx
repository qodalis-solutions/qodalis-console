import { useMemo, type ReactNode } from 'react';
import { Chart, ErrorBoundary, ReportTable, StatBlock, type ReportColumn } from '@qodalis/console-kit';
import type { DatasetResult, ReportBlock, ReportDefinition, ReportRun } from './api';
import { useI18n } from './i18n';
import MarkdownPreview from './MarkdownPreview';
import { spanClass } from './reportsView';
import { Alert, BUTTON } from './ui';

/** The dataset's columns and rows limited to the block's columns, in the block's order (all of them without a list). */
export function selectColumns(result: DatasetResult, keys?: string[]): { columns: ReportColumn[]; rows: unknown[][] } {
  if (!keys || keys.length === 0) return { columns: result.columns, rows: result.rows };
  const picked = keys.map(key => result.columns.findIndex(c => c.key === key)).filter(i => i >= 0);
  return { columns: picked.map(i => result.columns[i]), rows: result.rows.map(row => picked.map(i => row[i])) };
}

const columnOf = (run: ReportRun, dataset: string, key: string): ReportColumn | undefined => run.datasets[dataset]?.columns.find(c => c.key === key);

/** The currency of a stat, as the servers resolve it: the column's `currency`, else the value of its `currencyColumn` in the dataset's first row. */
function statCurrency(run: ReportRun, dataset: string, column?: ReportColumn): string | undefined {
  if (column?.currency) return column.currency;
  const result = run.datasets[dataset];
  if (!column?.currencyColumn || !result) return undefined;
  const at = result.columns.findIndex(c => c.key === column.currencyColumn);
  const code = at >= 0 ? result.rows[0]?.[at] : undefined;
  return code === null || code === undefined || String(code) === '' ? undefined : String(code);
}

function BlockBody({ block, run }: { block: ReportBlock; run: ReportRun }) {
  const { t } = useI18n();
  if (block.type === 'text') return <MarkdownPreview text={run.texts[block.id] ?? ''} empty={t('reports.block.noText')} />;
  const result = run.datasets[block.dataset];
  if (result?.error) return <Alert>{t('reports.block.datasetFailed', { dataset: block.dataset, message: result.error.message })}</Alert>;
  if (!result) return <Alert tone="warning">{t('reports.block.datasetMissing', { dataset: block.dataset })}</Alert>;

  if (block.type === 'stat') {
    const stat = run.stats[block.id];
    if (!stat) return <Alert tone="warning">{t('reports.block.noResult')}</Alert>;
    const column = columnOf(run, block.dataset, block.value);
    return (
      <StatBlock
        label={block.label ?? block.title ?? column?.label ?? block.value}
        value={stat.value}
        previous={stat.previous}
        change={stat.change}
        sparkline={stat.sparkline}
        format={block.format ?? column?.format}
        decimals={column?.decimals}
        currency={statCurrency(run, block.dataset, column)}
      />
    );
  }
  if (block.type === 'chart') {
    const data = run.charts[block.id];
    if (!data) return <Alert tone="warning">{t('reports.block.noResult')}</Alert>;
    const c = block.chart;
    return (
      <Chart
        data={data}
        ariaLabel={block.title ?? t('reports.block.chart')}
        timeZone={run.timeZone}
        options={{ stacked: c.stacked, horizontal: c.horizontal, percent: c.percent, yFormat: c.yFormat, y2Format: c.y2Format, currency: columnOf(run, block.dataset, c.series[0]?.column ?? '')?.currency }}
      />
    );
  }
  const { columns, rows } = selectColumns(result, block.columns);
  return (
    <>
      <ReportTable columns={columns} rows={rows} sort={block.sort} totals={block.totals} pageSize={block.pageSize} ariaLabel={block.title ?? block.dataset} />
      {result.truncated && <p className="mt-2 text-[11px] text-warning">{t('reports.block.truncated', { count: result.rowCount })}</p>}
    </>
  );
}

interface Props {
  definition: Pick<ReportDefinition, 'blocks'>;
  run: ReportRun;
  /** Blocks that can be pinned to the Overview (stat and chart) show the button with these. */
  isPinned?: (blockId: string) => boolean;
  onTogglePin?: (blockId: string) => void;
  /** Extra actions in the header of a block (the viewer puts the chart export there); null for none. */
  blockActions?: (block: ReportDefinition['blocks'][number]) => ReactNode;
}

/**
 * The blocks of a run on a 12-column grid (one column below `sm`). Each block has its own error boundary and shows its
 * dataset's error itself, so one failing block never takes the others down.
 */
export default function BlockGrid({ definition, run, isPinned, onTogglePin, blockActions }: Props) {
  const { t } = useI18n();
  const blocks = useMemo(() => definition.blocks, [definition.blocks]);
  return (
    <div className="grid grid-cols-1 sm:grid-cols-12 gap-4" data-testid="block-grid">
      {blocks.map(block => {
        const pinnable = onTogglePin && (block.type === 'stat' || block.type === 'chart');
        const pinned = pinnable && isPinned?.(block.id);
        const actions = blockActions?.(block);
        return (
          <section
            key={block.id}
            data-block={block.id}
            data-width={block.width ?? 12}
            aria-label={block.title ?? block.id}
            className={`min-w-0 bg-surface border border-border rounded-xl p-4 ${spanClass(block.width)}`}
          >
            {(block.title || pinnable || actions) && (
              <div className="flex items-start justify-between gap-2 mb-3">
                {block.title ? <h3 className="text-sm font-semibold text-heading">{block.title}</h3> : <span />}
                <div className="flex items-center gap-2 shrink-0">
                {actions}
                {pinnable && (
                  <button type="button" aria-pressed={!!pinned} onClick={() => onTogglePin(block.id)} className={`${BUTTON} shrink-0`} title={t('reports.pin.hint')}>
                    {pinned ? t('reports.pin.unpin') : t('reports.pin.pin')}
                  </button>
                )}
                </div>
              </div>
            )}
            <ErrorBoundary label={block.title ?? block.id} resetKeys={[run]}>
              <BlockBody block={block} run={run} />
            </ErrorBoundary>
          </section>
        );
      })}
    </div>
  );
}
