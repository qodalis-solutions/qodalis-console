import type { Go } from '../DockerContext';
import { useDocker } from '../DockerContext';
import { useOverviewData } from './data';
import DiskPanel from './DiskPanel';
import EventsPanel from './EventsPanel';
import HistoryCharts, { parseView } from './HistoryCharts';
import { parseRange } from './model';
import StatesPanel from './StatesPanel';
import SummaryTiles from './SummaryTiles';
import TopContainers from './TopContainers';

/**
 * The Overview tab of a host: summary tiles, CPU and memory over time, the busiest containers, disk usage, container
 * states, the events timeline and the containers that restart. The range (`?range=`) and view (`?chart=`) are kept in the URL.
 */
export default function OverviewTab({ range, chart, go }: { range: string | null; chart: string | null; go: Go }) {
  const { host } = useDocker();
  const rangeId = parseRange(range);
  const data = useOverviewData(host, rangeId);
  return (
    <div className="space-y-4 min-w-0" data-testid="docker-overview">
      <SummaryTiles containers={data.containers} info={data.info} counts={{ images: data.info.data?.images ?? null, volumes: data.volumes.data?.total ?? null, networks: data.networks.data?.total ?? null }} />
      <HistoryCharts history={data.history} range={rangeId} view={parseView(chart)} go={go} />
      <TopContainers stats={data.stats} history={data.history} go={go} />
      <div className="grid gap-3 grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 items-start">
        <DiskPanel disk={data.disk} go={go} />
        <StatesPanel containers={data.containers} go={go} />
      </div>
      <EventsPanel events={data.events} go={go} />
    </div>
  );
}
