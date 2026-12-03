import { SkeletonStatCard, useApi, useAsync, useConsole } from '@qodalis/console-kit';
import { getCurrentWeather } from './api';
import { conditionIcon } from './conditions';
import { NONE, weatherUnits } from './format';
import { useI18n } from './i18n';

/** Overview: the default location's condition and temperature; opens the weather page. */
export function CurrentWeatherCard() {
  const i18n = useI18n();
  const { t } = i18n;
  const api = useApi();
  const { navigate } = useConsole();
  const { data, loading, error } = useAsync(() => getCurrentWeather(api), [api]);
  if (loading && !data) return <SkeletonStatCard label={t('weather.title')} />;
  const units = weatherUnits(i18n);
  return (
    <button
      type="button"
      onClick={() => navigate('/')}
      aria-label={`${t('weather.openPage')}: ${data ? `${data.location}, ${units.temperature(data.temperatureC)}, ${data.condition ?? NONE}` : t('weather.error')}`}
      className="flex-1 min-w-[140px] w-full h-full text-left bg-surface border border-border rounded-xl p-4 hover:border-primary/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
    >
      <div className="text-[11px] text-subtle uppercase tracking-wide truncate">
        {t('weather.title')}{data ? ` · ${data.location}` : ''}
      </div>
      {data && !error ? (
        <>
          <div className="text-2xl font-semibold text-heading mt-1 flex items-center gap-2">
            <span aria-hidden className="text-xl leading-none">{conditionIcon(data.condition)}</span>
            <span className="tabular-nums">{units.temperature(data.temperatureC)}</span>
          </div>
          <div className="text-[11px] mt-0.5 text-subtle truncate">{data.condition ?? NONE}</div>
        </>
      ) : (
        <>
          <div className="text-2xl font-semibold text-heading mt-1">{NONE}</div>
          <div className="text-[11px] mt-0.5 text-error truncate" title={error ?? undefined}>{t('weather.error')}</div>
        </>
      )}
    </button>
  );
}
