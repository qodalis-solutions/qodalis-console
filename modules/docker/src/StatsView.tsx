import { useCallback, useEffect, useRef, useState } from 'react';
import { ChartCard, ChartLegend, EmptyState, ErrorState, LineChart, StatCard, errorText, formatBytes } from '@qodalis/console-kit';
import { getStats, type Stats } from './api';
import { useApi, useDocker, usePolling } from './DockerContext';
import { useI18n } from './i18n';

const SAMPLE_MS = 3000;
/** Samples kept: about 3 minutes. */
const MAX_SAMPLES = 60;

interface Sample {
  at: number;
  cpu: number;
  memory: number;
}

/** CPU and memory line charts built from `/stats` polled every 3 s while the view is open, and the latest figures. */
export default function StatsView({ id, running }: { id: string; running: boolean }) {
  const { t, formatNumber, formatDate } = useI18n();
  const api = useApi();
  const { host } = useDocker();
  const [samples, setSamples] = useState<Sample[]>([]);
  const [latest, setLatest] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const sample = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const res = await getStats(api, host, [id]);
      const s = res.stats.find(x => x.id === id || x.id.startsWith(id)) ?? res.stats[0];
      setError(null);
      if (s) {
        setLatest(s);
        setSamples(prev => [...prev, { at: res.at ? Date.parse(res.at) || Date.now() : Date.now(), cpu: s.cpuPercent, memory: s.memoryBytes }].slice(-MAX_SAMPLES));
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      inFlight.current = false;
    }
  }, [api, host, id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (running) void sample();
  }, [running, sample]);
  usePolling(() => void sample(), SAMPLE_MS, running);

  if (!running) return <EmptyState message={t('docker.stats.notRunning')} />;
  if (error && !latest) return <ErrorState title={t('docker.stats.failed')} error={error} onRetry={() => void sample()} />;
  if (!latest) return <EmptyState message={t('docker.stats.waiting')} />;

  const times = samples.map(s => s.at);
  const tick = (time: number) => formatDate(time, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const bytes = (n: number) => formatBytes(n, formatNumber);
  const limit = latest.memoryLimitBytes > 0 ? ` / ${bytes(latest.memoryLimitBytes)}` : '';
  const cpu = [{ key: 'cpu', label: t('docker.col.cpu'), color: 'var(--qcli-info)', values: samples.map(s => s.cpu) }];
  const memory = [{ key: 'mem', label: t('docker.col.memory'), color: 'var(--qcli-success)', values: samples.map(s => s.memory) }];

  return (
    <div className="space-y-4">
      {error && <ErrorState compact title={t('docker.stats.failed')} error={error} />}
      <div className="flex flex-wrap gap-3">
        <StatCard label={t('docker.col.cpu')} value={`${formatNumber(latest.cpuPercent, { maximumFractionDigits: 1 })}%`} />
        <StatCard label={t('docker.col.memory')} value={bytes(latest.memoryBytes)} sub={`${formatNumber(latest.memoryPercent, { maximumFractionDigits: 1 })}%${limit}`} />
        <StatCard label={t('docker.stats.network')} value={`↓ ${bytes(latest.netRxBytes)}`} sub={`↑ ${bytes(latest.netTxBytes)}`} />
        <StatCard label={t('docker.stats.block')} value={`R ${bytes(latest.blockReadBytes)}`} sub={`W ${bytes(latest.blockWriteBytes)}`} />
        <StatCard label={t('docker.stats.pids')} value={formatNumber(latest.pids)} />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title={t('docker.stats.cpuChart')} legend={<ChartLegend items={[{ label: t('docker.col.cpu'), color: 'var(--qcli-info)' }]} />}>
          <LineChart
            ariaLabel={t('docker.stats.cpuChart')}
            times={times}
            series={cpu}
            minMax={10}
            formatValue={v => `${formatNumber(v, { maximumFractionDigits: 1 })}%`}
            formatTime={tick}
            formatTick={tick}
          />
        </ChartCard>
        <ChartCard title={t('docker.stats.memoryChart')} legend={<ChartLegend items={[{ label: t('docker.col.memory'), color: 'var(--qcli-success)' }]} />}>
          <LineChart ariaLabel={t('docker.stats.memoryChart')} times={times} series={memory} formatValue={bytes} formatTime={tick} formatTick={tick} />
        </ChartCard>
      </div>
    </div>
  );
}
