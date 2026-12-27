import { Badge, Tooltip } from '@qodalis/console-kit';
import { MASKING_MODES, type DataExplorerSource } from './api';
import { useI18n } from './i18n';

export const BUTTON = 'px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
export const PRIMARY_BUTTON = 'px-4 py-1.5 text-xs font-medium bg-primary hover:bg-primary-hover text-on-primary rounded-lg transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/** The language, dialect, access and export badges of a source. */
export function SourceBadges({ source }: { source: DataExplorerSource }) {
  const { t } = useI18n();
  return (
    <span className="flex flex-wrap gap-1">
      <Badge variant="neutral">{source.language}</Badge>
      {source.dialect && <Badge variant="neutral">{source.dialect}</Badge>}
      {source.readOnly === true && <Badge variant="info">{t('dataExplorer.readOnly')}</Badge>}
      {source.readOnly === false && <Badge variant="warning">{t('dataExplorer.writable')}</Badge>}
      {source.masking && MASKING_MODES.includes(source.masking) && (
        <Tooltip content={() => <p className="max-w-[18rem] text-xs text-text whitespace-normal">{t(`dataExplorer.maskTip_${source.masking!}`)}</p>}>
          {describedBy => <span tabIndex={0} aria-describedby={describedBy} data-masking={source.masking} className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><Badge variant={source.masking === 'off' ? 'warning' : 'info'}>{t(`dataExplorer.maskBadge_${source.masking!}`)}</Badge></span>}
        </Tooltip>
      )}
      {source.canExport === true && <Badge variant="success">{t('dataExplorer.canExport')}</Badge>}
    </span>
  );
}
