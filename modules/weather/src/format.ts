import type { useI18n } from './i18n';

type Formatters = Pick<ReturnType<typeof useI18n>, 'formatNumber'>;

/** No value from wttr.in. */
export const NONE = '—';

/** Metric values as the API gives them, in the reader's language (`12 °C`, `14 km/h`, `71 %`). */
export function weatherUnits({ formatNumber }: Formatters) {
  const unit = (unit: string) => (value: number | null | undefined) =>
    value === null || value === undefined ? NONE : formatNumber(value, { style: 'unit', unit, maximumFractionDigits: 0 });
  return {
    temperature: unit('celsius'),
    speed: unit('kilometer-per-hour'),
    distance: unit('kilometer'),
    percent: (value: number | null | undefined) =>
      value === null || value === undefined ? NONE : formatNumber(value / 100, { style: 'percent', maximumFractionDigits: 0 }),
    pressure: (value: number | null | undefined) =>
      value === null || value === undefined ? NONE : `${formatNumber(value, { maximumFractionDigits: 0 })} hPa`,
  };
}
