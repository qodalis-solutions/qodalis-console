import { useI18n } from '../i18n';
import { BUTTON } from '../ui';
import type { SampleRows } from './sampleRows';

export interface PreviewDataBarProps {
  /** The collections the page shows (nothing is rendered without any). */
  used: readonly string[];
  sample: SampleRows;
  /** The collection of an item page (its rows can be switched), else null. */
  itemCollection: string | null;
  /** The chosen row (0-based; clamped to the rows there are). */
  rowIndex: number;
  onRow: (index: number) => void;
}

/** Above the preview of a page with data: the state of the sample rows, "Refresh data" and, on an item page, the row switcher. */
export default function PreviewDataBar({ used, sample, itemCollection, rowIndex, onRow }: PreviewDataBarProps) {
  const { t } = useI18n();
  if (used.length === 0) return null;
  const entry = itemCollection ? sample.entries[itemCollection] : undefined;
  const count = entry?.loaded ? entry.rows.length : 0;
  const index = Math.min(Math.max(rowIndex, 0), Math.max(count - 1, 0));
  const key = entry?.keyField && count > 0 ? entry.rows[index]?.[entry.keyField] : null;
  const step = 'rounded px-2 py-0.5 text-sm text-text enabled:hover:bg-control-hover disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
  return (
    <div role="group" aria-label={t('site.preview.data')} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-control px-3 py-1.5 text-xs text-muted">
      {itemCollection && count > 0 && (
        <span className="flex items-center gap-1">
          <button type="button" className={step} disabled={index === 0} aria-label={t('site.preview.row.prev')} onClick={() => onRow(index - 1)}><span aria-hidden>‹</span></button>
          <span aria-live="polite" className="tabular-nums text-text">
            {t('site.preview.row.of', { n: index + 1, count })}
            {key !== null && key !== undefined && key !== '' ? <span className="text-subtle"> · {String(key)}</span> : null}
          </span>
          <button type="button" className={step} disabled={index >= count - 1} aria-label={t('site.preview.row.next')} onClick={() => onRow(index + 1)}><span aria-hidden>›</span></button>
        </span>
      )}
      {itemCollection && entry?.status === 'ready' && count === 0 && <span>{t('site.preview.row.none')}</span>}
      {sample.loading && <span role="status">{t('site.preview.data.loading')}</span>}
      {sample.failed.length > 0 && <span role="alert" className="text-error">{t('site.preview.data.failed', { collections: sample.failed.join(', ') })}</span>}
      <button type="button" className={`${BUTTON} ml-auto`} disabled={sample.loading} onClick={sample.refresh}>{t('site.preview.data.refresh')}</button>
    </div>
  );
}
