/** The first non-empty line of a query, cut. */
export function firstLine(text: string, max = 90): string {
  const line = text.split('\n').find(l => l.trim())?.trim() ?? '';
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** How a number with a unit is written (the page's `formatNumber`, so the unit follows the Console's language). */
type FormatNumber = (value: number, options?: Intl.NumberFormatOptions) => string;

/**
 * "320 ms", "1.4 s", "2 min 5 s". With `formatNumber` the units are the language's own (`Intl` unit format); without it they
 * are the English abbreviations.
 */
export function shortTime(ms: number, formatNumber?: FormatNumber): string {
  const unit = (value: number, name: 'millisecond' | 'second' | 'minute', short: string, digits = 0): string =>
    formatNumber
      ? formatNumber(value, { style: 'unit', unit: name, unitDisplay: 'short', minimumFractionDigits: digits, maximumFractionDigits: digits })
      : `${digits ? value.toFixed(digits) : value} ${short}`;
  if (ms < 1000) return unit(Math.max(0, Math.round(ms)), 'millisecond', 'ms');
  if (ms < 60000) return unit(ms < 10000 ? Number((ms / 1000).toFixed(1)) : Math.round(ms / 1000), 'second', 's', ms < 10000 ? 1 : 0);
  return `${unit(Math.floor(ms / 60000), 'minute', 'min')} ${unit(Math.round((ms % 60000) / 1000), 'second', 's')}`;
}
