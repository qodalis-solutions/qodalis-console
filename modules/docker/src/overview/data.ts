import { useAsync, type AsyncResult } from '@qodalis/console-kit';
import type { EventsSummary, StatsHistory } from '../api';
import { getAllContainers, getDiskUsage, getEventsSummary, getInfo, getNetworks, getStats, getStatsHistory, getVolumes } from '../api';
import { useApi, usePolling } from '../DockerContext';
import { historyPollMs, rangeWindow, type RangeId } from './model';

/** How often each part of the tab asks again (the history never faster than its sampler's interval). */
/** What a route answered, or that the server does not have it (older server). */
export const UNSUPPORTED = 'unsupported' as const;
export type Served<T> = T | typeof UNSUPPORTED;

export const POLL = { containers: 15_000, stats: 10_000, info: 30_000, disk: 60_000, events: 60_000 } as const;

/** Everything the Overview tab shows, each part loaded and refreshed on its own, so one failing route breaks only its panel. */
export function useOverviewData(host: string | undefined, range: RangeId) {
  const api = useApi();
  const info = useAsync(() => getInfo(api, host), [api, host]);
  const containers = useAsync(() => getAllContainers(api, host, { all: true }), [api, host]);
  const stats = useAsync(() => getStats(api, host), [api, host]);
  const disk = useAsync(() => getDiskUsage(api, host), [api, host]);
  const volumes = useAsync(() => getVolumes(api, host, { page: 1, size: 1 }), [api, host]);
  const networks = useAsync(() => getNetworks(api, host, { page: 1, size: 1 }), [api, host]);
  const history = useAsync<Served<StatsHistory>>(async () => (await getStatsHistory(api, host, rangeWindow(range, Date.now()))) ?? UNSUPPORTED, [api, host, range]);
  const events = useAsync<Served<EventsSummary>>(async () => (await getEventsSummary(api, host, 24)) ?? UNSUPPORTED, [api, host]);

  usePolling(info.refresh, POLL.info);
  usePolling(containers.refresh, POLL.containers);
  usePolling(stats.refresh, POLL.stats);
  usePolling(disk.refresh, POLL.disk);
  usePolling(volumes.refresh, POLL.disk);
  usePolling(networks.refresh, POLL.disk);
  // Without a sampler or a route there is nothing new to ask for
  const sampling = history.data !== UNSUPPORTED && history.data?.enabled !== false;
  usePolling(history.refresh, historyPollMs(history.data === UNSUPPORTED ? undefined : history.data?.intervalSeconds), sampling);
  usePolling(events.refresh, POLL.events, events.data !== UNSUPPORTED);
  return { info, containers, stats, disk, volumes, networks, history, events };
}

export type OverviewData = ReturnType<typeof useOverviewData>;
export type { AsyncResult };
