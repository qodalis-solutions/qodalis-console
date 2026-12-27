import { useMemo } from 'react';
import { Chart, Select } from '@qodalis/console-kit';
import type { DataExplorerResultSet } from '../api';
import { useI18n } from '../i18n';
import { CHART_KINDS, CHART_ROWS, numericColumns, toChartData, validChoice, type ChartChoice, type ChartKind } from './chart';
import { modelOf } from './gridModel';

export interface ChartTabProps {
  set: DataExplorerResultSet;
  choice: ChartChoice | undefined;
  onChoice: (choice: ChartChoice) => void;
}

/** Chart of the loaded rows (the first 500): the kind, the category column and the value columns are the reader's to pick. */
export default function ChartTab({ set, choice, onChoice }: ChartTabProps) {
  const { t } = useI18n();
  const model = useMemo(() => modelOf(set), [set]);
  const numeric = useMemo(() => numericColumns(model), [model]);
  const current = validChoice(choice, model);
  const data = useMemo(() => (current ? toChartData(model.columns, model.types, model.rows, current) : undefined), [model, current]);
  if (!current || !data) return null;

  const pick = (change: Partial<ChartChoice>) => onChoice({ ...current, ...change });
  const toggle = (i: number) => {
    if (current.kind === 'donut') return pick({ values: [i] });
    const values = current.values.includes(i) ? current.values.filter(v => v !== i) : [...current.values, i].sort((a, b) => a - b);
    if (values.length > 0) pick({ values });
  };
  const rowNumber = '__row__';

  return (
    <div className="p-3 space-y-3 min-w-0 overflow-auto h-full">
      <div className="flex flex-wrap items-end gap-3">
        <Select<ChartKind>
          label={t('results.chartKind')}
          width="auto"
          options={CHART_KINDS.map(kind => ({ value: kind, label: t(`results.chartKind_${kind}`) }))}
          value={current.kind}
          onChange={kind => pick({ kind, values: kind === 'donut' ? current.values.slice(0, 1) : current.values })}
        />
        <Select
          label={t('results.chartCategory')}
          width="auto"
          options={[{ value: rowNumber, label: t('results.chartRowNumber') }, ...model.columns.map((name, i) => ({ value: String(i), label: name }))]}
          value={current.category === null ? rowNumber : String(current.category)}
          onChange={value => pick({ category: value === rowNumber ? null : Number(value) })}
        />
        <fieldset className="min-w-0">
          <legend className="text-xs text-subtle mb-1">{t('results.chartValues')}</legend>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {numeric.map(i => (
              <label key={i} className="inline-flex items-center gap-1.5 text-xs text-text">
                <input type={current.kind === 'donut' ? 'radio' : 'checkbox'} name="chart-values" checked={current.values.includes(i)} onChange={() => toggle(i)} />
                {model.columns[i]}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      {data.truncated && <p className="text-xs text-subtle">{t('results.chartCut', { count: CHART_ROWS })}</p>}
      <Chart data={data} ariaLabel={t('results.chartLabel')} />
    </div>
  );
}
