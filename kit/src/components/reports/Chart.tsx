import { useMemo, useState } from 'react';
import { useKitLocale, useKitText } from '../../i18n/text';
import { ChartTooltip } from '../charts/chartParts';
import { spreadTicks, useElementWidth } from '../charts/chartUtils';
import { axisDomain, categoryLabel, chartValue, extent, seriesColor, tickValue, type Domain } from './chartModel';
import type { ReportChartData, ReportChartOptions, ReportChartSeries } from './types';

interface Props {
  data: ReportChartData;
  options?: ReportChartOptions;
  height?: number;
  ariaLabel: string;
  /** Start in the table view. */
  initialView?: 'chart' | 'table';
  /** The run's time zone (IANA): date categories are labelled in it. */
  timeZone?: string;
}

const AXIS_LEFT = 52;
const AXIS_RIGHT = 52;
const PAD = 8;
const X_LABELS = 22;
const CATEGORY_WIDTH = 104;

const isNumber = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * A report chart block drawn from the server's `ReportChartData` (line, area, bar grouped / stacked / horizontal, donut,
 * scatter, combo with a right axis): a tooltip per category, a legend whose entries show and hide a series, and a Table
 * view of the same numbers. Colors come from the theme tokens, so light and dark both work.
 */
export default function Chart({ data, options = {}, height = 260, ariaLabel, initialView = 'chart', timeZone = 'UTC' }: Props) {
  const { t } = useKitText();
  const locale = useKitLocale();
  const [view, setView] = useState<'chart' | 'table'>(initialView);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const donut = data.kind === 'donut';
  const empty = data.categories.length === 0 || data.series.every(s => s.values.every(v => !isNumber(v)));
  const toggle = (key: string) => setHidden(prev => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });

  const legend = donut
    ? data.categories.map((c, i) => ({ key: String(i), label: categoryLabel(c, data.xType, data.categories, locale, timeZone), color: seriesColor(i, String(c)) }))
    : data.series.map((s, i) => ({ key: s.key, label: s.label, color: seriesColor(i, s.label) }));

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!empty && view === 'chart' ? (
          <ul aria-label={ariaLabel} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            {legend.map(item => {
              const off = hidden.has(item.key);
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    aria-pressed={!off}
                    aria-label={t('reportToggleSeries', { name: item.label })}
                    onClick={() => toggle(item.key)}
                    className={`flex items-center gap-1.5 rounded px-1 py-0.5 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${off ? 'opacity-50 line-through' : ''}`}
                  >
                    <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: item.color }} aria-hidden />
                    <span>{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <span />}
        {!empty && (
          <div role="group" aria-label={ariaLabel} className="inline-flex rounded-lg border border-border overflow-hidden text-xs">
            {(['chart', 'table'] as const).map(id => (
              <button
                key={id}
                type="button"
                aria-pressed={view === id}
                onClick={() => setView(id)}
                className={`px-2.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${view === id ? 'bg-control text-heading font-medium' : 'text-muted hover:text-text'}`}
              >
                {t(id === 'chart' ? 'reportViewChart' : 'reportViewTable')}
              </button>
            ))}
          </div>
        )}
      </div>
      {empty ? (
        <div role="status" className="px-4 py-6 text-center text-sm text-subtle">{t('reportNoData')}</div>
      ) : view === 'table' ? (
        <DataView data={data} options={options} locale={locale} timeZone={timeZone} />
      ) : donut ? (
        <Donut data={data} options={options} hidden={hidden} height={height} ariaLabel={ariaLabel} locale={locale} timeZone={timeZone} />
      ) : (
        <Cartesian data={data} options={options} hidden={hidden} height={height} ariaLabel={ariaLabel} locale={locale} timeZone={timeZone} />
      )}
    </div>
  );
}

function DataView({ data, options, locale, timeZone }: { data: ReportChartData; options: ReportChartOptions; locale: string; timeZone: string }) {
  const { t, formatNumber } = useKitText();
  const donut = data.kind === 'donut';
  const values = data.series[0]?.values ?? [];
  const total = donut ? values.reduce<number>((sum, v) => sum + (isNumber(v) ? v : 0), 0) : 0;
  return (
    <div className="overflow-auto max-h-80 border border-border rounded-lg">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-surface">
          <tr className="border-b border-border/75 text-subtle">
            <th scope="col" className="px-3 py-2 text-left font-medium">{t('reportCategory')}</th>
            {donut ? (
              <>
                <th scope="col" className="px-3 py-2 text-right font-medium">{data.series[0]?.label}</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">{t('reportShare')}</th>
              </>
            ) : data.series.map(s => <th key={s.key} scope="col" className="px-3 py-2 text-right font-medium whitespace-nowrap">{s.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {data.categories.map((category, i) => (
            <tr key={i} className="border-b border-border/50 last:border-0">
              <th scope="row" className="px-3 py-1.5 text-left font-normal text-text whitespace-nowrap">{categoryLabel(category, data.xType, data.categories, locale, timeZone)}</th>
              {donut ? (
                <>
                  <td className="px-3 py-1.5 text-right tabular-nums">{chartValue(values[i] ?? null, 'left', options, locale)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{total > 0 && isNumber(values[i]) ? `${formatNumber(Math.round((values[i] as number / total) * 1000) / 10)}%` : '—'}</td>
                </>
              ) : data.series.map(s => (
                <td key={s.key} className="px-3 py-1.5 text-right tabular-nums">{chartValue(s.values[i] ?? null, s.axis === 'right' ? 'right' : 'left', options, locale)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Donut({ data, options, hidden, height, ariaLabel, locale, timeZone }: { data: ReportChartData; options: ReportChartOptions; hidden: ReadonlySet<string>; height: number; ariaLabel: string; locale: string; timeZone: string }) {
  const { formatNumber } = useKitText();
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const values = data.series[0]?.values ?? [];
  const shown = values.map((v, i) => (isNumber(v) && v > 0 && !hidden.has(String(i)) ? v : 0));
  const total = shown.reduce((a, b) => a + b, 0);
  const size = Math.min(width, height);
  const stroke = Math.max(14, size * 0.18);
  const radius = Math.max(0, size / 2 - stroke / 2 - 2);
  const circumference = 2 * Math.PI * radius;
  const slices = shown.map((v, i) => ({
    i,
    fraction: total > 0 ? v / total : 0,
    start: total > 0 ? shown.slice(0, i).reduce((a, b) => a + b, 0) / total : 0,
  }));
  const label = (i: number) => categoryLabel(data.categories[i], data.xType, data.categories, locale, timeZone);
  return (
    <div ref={ref} className="relative select-none flex justify-center" onPointerLeave={() => setActive(null)}>
      {width > 0 && (
        <svg width={size} height={size} role="group" aria-label={ariaLabel} data-testid="chart-svg" className="block overflow-visible">
          <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            {slices.filter(s => s.fraction > 0).map(s => (
              <circle
                key={s.i}
                data-slice={s.i}
                cx={size / 2} cy={size / 2} r={radius} fill="none"
                stroke={seriesColor(s.i, String(data.categories[s.i]))}
                strokeWidth={active === s.i ? stroke + 4 : stroke}
                strokeDasharray={`${Math.max(0, s.fraction * circumference - (slices.filter(x => x.fraction > 0).length > 1 ? 1.5 : 0))} ${circumference}`}
                strokeDashoffset={-s.start * circumference}
                tabIndex={0}
                role="img"
                aria-label={`${label(s.i)}: ${chartValue(values[s.i], 'left', options, locale)} (${formatNumber(Math.round(s.fraction * 1000) / 10)}%)`}
                onPointerEnter={() => setActive(s.i)}
                onFocus={() => setActive(s.i)}
                onBlur={() => setActive(null)}
                className="outline-none focus-visible:stroke-[var(--qcli-heading)]"
              />
            ))}
          </g>
          <text x={size / 2} y={size / 2} textAnchor="middle" dy="0.35em" className="fill-heading text-sm font-semibold tabular-nums">
            {chartValue(data.total ?? values.reduce<number>((sum, v) => sum + (isNumber(v) ? v : 0), 0), 'left', options, locale)}
          </text>
        </svg>
      )}
      {active !== null && (
        <ChartTooltip
          x={width / 2} y={size / 2 - 8} width={width} title={label(active)}
          rows={[{ label: `${formatNumber(Math.round((total > 0 ? shown[active] / total : 0) * 1000) / 10)}%`, value: chartValue(values[active], 'left', options, locale), color: seriesColor(active, String(data.categories[active])) }]}
        />
      )}
    </div>
  );
}

function Cartesian({ data, options, hidden, height, ariaLabel, locale, timeZone }: { data: ReportChartData; options: ReportChartOptions; hidden: ReadonlySet<string>; height: number; ariaLabel: string; locale: string; timeZone: string }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const n = data.categories.length;
  const horizontal = data.kind === 'bar' && !!options.horizontal;
  const stacked = !!options.stacked;
  const kindOf = (s: ReportChartSeries): 'bar' | 'line' | 'area' | 'scatter' =>
    data.kind === 'combo' ? (s.kind ?? 'bar') : data.kind === 'bar' ? 'bar' : (data.kind as 'line' | 'area' | 'scatter');
  const all = data.series.map((s, index) => ({ s, index, kind: kindOf(s), axis: (s.axis === 'right' && data.kind === 'combo' ? 'right' : 'left') as 'left' | 'right' }));
  const visible = all.filter(x => !hidden.has(x.s.key));
  const hasRight = visible.some(x => x.axis === 'right');
  const bars = visible.filter(x => x.kind === 'bar');
  const areas = visible.filter(x => x.kind === 'area');
  const bandMode = bars.length > 0;

  const margin = { left: horizontal ? CATEGORY_WIDTH : AXIS_LEFT, right: hasRight ? AXIS_RIGHT : PAD, top: PAD, bottom: X_LABELS };
  const plotW = Math.max(0, width - margin.left - margin.right);
  const plotH = Math.max(0, height - margin.top - margin.bottom);

  const domains = useMemo(() => {
    const make = (axis: 'left' | 'right'): Domain => {
      const group = visible.filter(x => x.axis === axis);
      const stackedGroup = group.filter(x => stacked && (x.kind === 'bar' || x.kind === 'area'));
      const loose = group.filter(x => !stackedGroup.includes(x));
      const a = extent(stackedGroup.map(x => x.s), true, n);
      const b = extent(loose.map(x => x.s), false, n);
      const integer = group.every(x => x.s.values.every(v => !isNumber(v) || Number.isInteger(v)));
      return axisDomain(Math.min(a.lo, b.lo), Math.max(a.hi, b.hi), integer);
    };
    return { left: make('left'), right: make('right') };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, hidden, stacked, n]);

  const scale = (axis: 'left' | 'right', value: number) => {
    const d = domains[axis];
    const f = (value - d.min) / (d.max - d.min || 1);
    return horizontal ? margin.left + f * plotW : margin.top + plotH * (1 - f);
  };
  const slot = (horizontal ? plotH : plotW) / Math.max(1, n);
  const xNumeric = data.kind === 'scatter' && data.xType === 'number' && data.categories.every(c => typeof c === 'number');
  const xRange = xNumeric ? { lo: Math.min(...(data.categories as number[])), hi: Math.max(...(data.categories as number[])) } : null;
  const pos = (i: number): number => {
    if (xRange) return margin.left + (xRange.hi === xRange.lo ? plotW / 2 : ((data.categories[i] as number - xRange.lo) / (xRange.hi - xRange.lo)) * plotW);
    if (horizontal) return margin.top + (i + 0.5) * slot;
    if (bandMode) return margin.left + (i + 0.5) * slot;
    return margin.left + (n === 1 ? plotW / 2 : (i * plotW) / (n - 1));
  };
  const point = (axis: 'left' | 'right', i: number, value: number) => (horizontal ? `${scale(axis, value).toFixed(1)},${pos(i).toFixed(1)}` : `${pos(i).toFixed(1)},${scale(axis, value).toFixed(1)}`);
  const zeroLeft = scale('left', 0);

  const linePath = (values: (number | null)[], axis: 'left' | 'right') => {
    let d = '';
    let pen = false;
    values.forEach((v, i) => {
      if (!isNumber(v)) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${point(axis, i, v)}`;
      pen = true;
    });
    return d;
  };
  // Stacked areas sit on the ones below them
  const baseline = new Array<number>(n).fill(0);
  const areaPaths = areas.map(x => {
    const lower = stacked ? [...baseline] : new Array<number>(n).fill(0);
    const upper = x.s.values.map((v, i) => lower[i] + (isNumber(v) ? v : 0));
    if (stacked) upper.forEach((v, i) => { baseline[i] = v; });
    const top = upper.map((v, i) => `${i === 0 ? 'M' : 'L'}${point(x.axis, i, v)}`).join('');
    const bottom = [...lower.keys()].reverse().map(i => `L${point(x.axis, i, lower[i])}`).join('');
    return { x, fill: `${top}${bottom}Z`, line: top };
  });

  const barWidth = bars.length === 0 ? 0 : stacked ? slot * 0.62 : (slot * 0.74) / bars.length;
  const xLabelCount = Math.max(2, Math.floor((horizontal ? plotH / 18 : plotW / 72)));
  const labelIndexes = new Set(spreadTicks(n, xLabelCount));

  const hit = (i: number) => `${categoryLabel(data.categories[i], data.xType, data.categories, locale, timeZone)}: ${visible.map(x => `${x.s.label} ${chartValue(x.s.values[i] ?? null, x.axis, options, locale)}`).join(', ')}`;
  const tooltipPos = (() => {
    if (active === null) return null;
    const ys = visible.flatMap(x => (isNumber(x.s.values[active]) ? [scale(x.axis, x.s.values[active] as number)] : []));
    if (horizontal) return { x: ys.length ? Math.max(...ys) : margin.left, y: pos(active) + 8 };
    return { x: pos(active), y: ys.length ? Math.min(...ys) : margin.top };
  })();

  return (
    <div ref={ref} className="relative select-none" onPointerLeave={() => setActive(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="group" aria-label={ariaLabel} data-testid="chart-svg" data-kind={data.kind} className="block overflow-visible">
          {/* Gridlines and value ticks */}
          {domains.left.ticks.map(tick => (
            <g key={tick}>
              {horizontal ? (
                <>
                  <line x1={scale('left', tick)} x2={scale('left', tick)} y1={margin.top} y2={margin.top + plotH} stroke="var(--qcli-border)" strokeWidth={1} shapeRendering="crispEdges" />
                  <text x={scale('left', tick)} y={height - 4} textAnchor="middle" className="fill-subtle text-[10px] tabular-nums">{tickValue(tick, 'left', options, locale)}</text>
                </>
              ) : (
                <>
                  <line x1={margin.left} x2={margin.left + plotW} y1={scale('left', tick)} y2={scale('left', tick)} stroke="var(--qcli-border)" strokeWidth={1} shapeRendering="crispEdges" />
                  <text x={margin.left - 8} y={scale('left', tick)} dy="0.32em" textAnchor="end" className="fill-subtle text-[10px] tabular-nums">{tickValue(tick, 'left', options, locale)}</text>
                </>
              )}
            </g>
          ))}
          {hasRight && domains.right.ticks.map(tick => (
            <text key={`r${tick}`} x={margin.left + plotW + 8} y={scale('right', tick)} dy="0.32em" textAnchor="start" className="fill-subtle text-[10px] tabular-nums">{tickValue(tick, 'right', options, locale)}</text>
          ))}
          {/* Category labels */}
          {data.categories.map((c, i) => labelIndexes.has(i) && (
            horizontal ? (
              <text key={i} x={margin.left - 8} y={pos(i)} dy="0.32em" textAnchor="end" className="fill-subtle text-[10px]">{truncate(categoryLabel(c, data.xType, data.categories, locale, timeZone), 16)}</text>
            ) : (
              <text key={i} x={pos(i)} y={height - 4} textAnchor="middle" className="fill-subtle text-[10px]">{categoryLabel(c, data.xType, data.categories, locale, timeZone)}</text>
            )
          ))}

          {areaPaths.map(({ x, fill, line }) => (
            <g key={x.s.key}>
              <path data-series={x.s.key} data-kind="area" d={fill} fill={seriesColor(x.index, x.s.label)} opacity={0.18} />
              <path d={line} fill="none" stroke={seriesColor(x.index, x.s.label)} strokeWidth={2} strokeLinejoin="round" />
            </g>
          ))}

          {bars.map((x, b) => <g key={x.s.key}>{x.s.values.map((v, i) => {
            if (!isNumber(v)) return null;
            const color = seriesColor(x.index, x.s.label);
            // Stacked: offset by the bars below in the same direction
            let offset = 0;
            if (stacked) for (const other of bars.slice(0, b)) { const o = other.s.values[i]; if (isNumber(o) && (o >= 0) === (v >= 0)) offset += o; }
            const from = scale(x.axis, stacked ? offset : 0);
            const to = scale(x.axis, stacked ? offset + v : v);
            const lane = stacked ? 0 : b * barWidth - (barWidth * bars.length) / 2;
            const center = pos(i);
            const common = { 'data-series': x.s.key, 'data-kind': 'bar', fill: color, rx: 2 } as const;
            return horizontal
              ? <rect key={i} {...common} x={Math.min(from, to)} width={Math.max(1, Math.abs(to - from))} y={center + lane - (stacked ? barWidth / 2 : 0)} height={Math.max(1, barWidth - (stacked ? 0 : 1))} />
              : <rect key={i} {...common} y={Math.min(from, to)} height={Math.max(1, Math.abs(to - from))} x={center + lane - (stacked ? barWidth / 2 : 0)} width={Math.max(1, barWidth - (stacked ? 0 : 1))} />;
          })}</g>)}

          {visible.filter(x => x.kind === 'line').map(x => (
            <g key={x.s.key}>
              <path data-series={x.s.key} data-kind="line" d={linePath(x.s.values, x.axis)} fill="none" stroke={seriesColor(x.index, x.s.label)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={x.axis === 'right' ? '5 3' : undefined} />
              {n <= 40 && x.s.values.map((v, i) => isNumber(v) && <circle key={i} cx={pos(i)} cy={scale(x.axis, v)} r={2.5} fill={seriesColor(x.index, x.s.label)} />)}
            </g>
          ))}
          {visible.filter(x => x.kind === 'scatter').map(x => (
            <g key={x.s.key} data-series={x.s.key} data-kind="scatter">
              {x.s.values.map((v, i) => isNumber(v) && <circle key={i} cx={pos(i)} cy={scale(x.axis, v)} r={4} fill={seriesColor(x.index, x.s.label)} fillOpacity={0.75} />)}
            </g>
          ))}

          <line x1={margin.left} x2={margin.left + plotW} y1={horizontal ? margin.top + plotH : zeroLeft} y2={horizontal ? margin.top + plotH : zeroLeft} stroke="var(--qcli-border)" strokeWidth={1} shapeRendering="crispEdges" />
          {active !== null && (horizontal
            ? <line x1={margin.left} x2={margin.left + plotW} y1={pos(active)} y2={pos(active)} stroke="var(--qcli-subtle)" strokeDasharray="3 3" />
            : <line x1={pos(active)} x2={pos(active)} y1={margin.top} y2={margin.top + plotH} stroke="var(--qcli-subtle)" strokeDasharray="3 3" />)}

          {/* One hit area per category: pointer and keyboard */}
          {data.categories.map((_, i) => {
            const center = pos(i);
            const size = xRange ? Math.max(12, plotW / Math.max(1, n)) : slot;
            return (
              <rect
                key={i}
                data-category={i}
                role="img"
                aria-label={hit(i)}
                tabIndex={0}
                x={horizontal ? margin.left : center - size / 2}
                y={horizontal ? center - size / 2 : margin.top}
                width={horizontal ? plotW : size}
                height={horizontal ? size : plotH}
                fill="transparent"
                className="outline-none focus-visible:stroke-[var(--qcli-primary)]"
                onPointerEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              />
            );
          })}
        </svg>
      )}
      {active !== null && tooltipPos && (
        <ChartTooltip
          x={tooltipPos.x}
          y={tooltipPos.y}
          width={width}
          title={categoryLabel(data.categories[active], data.xType, data.categories, locale, timeZone)}
          rows={visible.map(x => ({ label: x.s.label, value: chartValue(x.s.values[active] ?? null, x.axis, options, locale), color: seriesColor(x.index, x.s.label) }))}
        />
      )}
    </div>
  );
}

const truncate = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
