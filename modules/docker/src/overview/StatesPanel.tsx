import { Chart, ErrorState, SkeletonChartCard, type AsyncResult } from '@qodalis/console-kit';
import type { Container } from '../api';
import type { Go } from '../DockerContext';
import { useI18n } from '../i18n';
import { STACK_COLOR, STATE_COLOR, stackBars, stateSlices, type StateKey } from './model';
import { Panel } from './Panel';

/** The containers by state and health (donut) and, per compose stack, how many run, are unhealthy or are stopped. */
export default function StatesPanel({ containers, go }: { containers: AsyncResult<Container[]>; go: Go }) {
  const { t } = useI18n();
  const title = t('docker.ov.statesTitle');
  const stacksTitle = t('docker.ov.stacksTitle');
  const label = (key: StateKey) => (key === 'running' ? t('docker.ov.state.running') : key === 'healthy' || key === 'unhealthy' || key === 'starting' ? t(`docker.health.${key}`) : t(`docker.state.${key}`));
  const list = containers.data;
  const slices = list ? stateSlices(list) : [];
  const colors = new Map(slices.map(s => [label(s.key), STATE_COLOR[s.key]]));
  const donut = {
    kind: 'donut' as const,
    xType: 'category' as const,
    categories: slices.map(s => label(s.key)),
    series: [{ key: 'count', label: t('docker.col.containers'), values: slices.map(s => s.count) }],
    total: list?.length ?? 0,
  };
  const stackLabels = { running: t('docker.state.running'), unhealthy: t('docker.health.unhealthy'), stopped: t('docker.ov.tile.stopped') };
  const stacks = list ? stackBars(list, stackLabels) : null;
  return (
    <>
      <Panel title={title}>
        {containers.loading && !list ? (
          <SkeletonChartCard height={180} label={t('docker.loading')} />
        ) : containers.error && !list ? (
          <ErrorState compact title={t('docker.loadFailed')} error={containers.error} onRetry={containers.refetch} />
        ) : (
          <Chart data={donut} height={180} ariaLabel={title} colorOf={key => colors.get(key)} />
        )}
      </Panel>
      <Panel title={stacksTitle}>
        {containers.loading && !list ? (
          <SkeletonChartCard height={180} label={t('docker.loading')} />
        ) : stacks && stacks.categories.length > 0 ? (
          <Chart
            data={stacks}
            options={{ stacked: true, horizontal: true }}
            height={Math.max(120, 36 + stacks.categories.length * 26)}
            ariaLabel={stacksTitle}
            colorOf={key => STACK_COLOR[key]}
            onSelect={hit => go({ tab: 'stacks', stack: String(hit.category) })}
          />
        ) : (
          <p role="status" className="px-4 py-6 text-center text-sm text-subtle">{t('docker.ov.noStacks')}</p>
        )}
      </Panel>
    </>
  );
}
