import { useI18n } from '../i18n';
import { useElapsed, type RunState } from './useRun';

/** The seconds a run has taken, with one decimal in the reader's format ("1.2 s"), counting while it runs. */
export function useElapsedText(run: RunState | undefined): string {
  const { t, formatNumber } = useI18n();
  const ms = useElapsed(run);
  return t('editor.elapsed', { seconds: formatNumber(ms / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
}
