import { StatBlock, type AsyncResult } from '@qodalis/console-kit';
import type { Container, Info } from '../api';
import { useI18n } from '../i18n';
import { CARD } from '../ui';
import { containerTiles } from './model';

/** One tile: a number (the kit's stat block) or a text, in a card. */
function Tile({ children }: { children: React.ReactNode }) {
  return <div className={`${CARD} p-3 min-w-0`}>{children}</div>;
}

export interface TileCounts {
  images: number | null;
  volumes: number | null;
  networks: number | null;
}

/** The summary row: containers by state, images, volumes, networks, the engine's version and the host's CPUs and memory. */
export default function SummaryTiles({ containers, info, counts }: { containers: AsyncResult<Container[]>; info: AsyncResult<Info>; counts: TileCounts }) {
  const { t } = useI18n();
  const tiles = containers.data ? containerTiles(containers.data) : null;
  const i = info.data;
  const num = (label: string, value: number | null | undefined, extra: { goodWhen?: 'up' | 'down'; tone?: string } = {}) => (
    <Tile key={label}>
      <StatBlock label={label} value={value ?? null} decimals={0} goodWhen={extra.goodWhen} />
    </Tile>
  );
  return (
    <div data-testid="overview-tiles" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
      {num(t('docker.ov.tile.running'), tiles?.running)}
      {num(t('docker.ov.tile.stopped'), tiles?.stopped)}
      {num(t('docker.ov.tile.unhealthy'), tiles?.unhealthy, { goodWhen: 'down' })}
      {num(t('docker.ov.tile.restarting'), tiles?.restarting, { goodWhen: 'down' })}
      {num(t('docker.ov.tile.images'), counts.images ?? i?.images)}
      {num(t('docker.ov.tile.volumes'), counts.volumes)}
      {num(t('docker.ov.tile.networks'), counts.networks)}
      <Tile>
        <div className="text-xs text-muted truncate">{t('docker.ov.tile.version')}</div>
        <div data-testid="stat-value" className="text-2xl font-semibold text-heading tabular-nums truncate" title={i ? `${i.version} (API ${i.apiVersion})` : undefined}>{i?.version ?? '—'}</div>
      </Tile>
      {num(t('docker.ov.tile.cpus'), i?.cpus)}
      <Tile>
        <StatBlock label={t('docker.ov.tile.memory')} value={i?.memoryBytes ?? null} format="bytes" />
      </Tile>
    </div>
  );
}
