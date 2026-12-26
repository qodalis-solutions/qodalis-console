import type { MessageKey } from '../../i18n';

type T = (key: MessageKey, params?: Record<string, string | number>) => string;

/**
 * A CPU reading as people read it. The servers report percent of ONE core (it can exceed 100): with the number of cores it is shown
 * as a share of the machine ("14 % of 8 cores"), without it as what it is ("116 % of one core").
 */
export function cpuText(percent: number, cores: number | null | undefined, t: T, formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string): string {
  const shown = (value: number) => formatNumber(value, { maximumFractionDigits: 1 });
  if (typeof cores === 'number' && Number.isFinite(cores) && cores > 1) return t('system.cpuOfCores', { percent: shown(percent / cores), cores: formatNumber(cores) });
  return t('system.cpuOfOne', { percent: shown(percent) });
}
