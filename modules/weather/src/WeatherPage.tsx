import { useId, useState, type FormEvent } from 'react';
import { EmptyState, ErrorState, PageHeader, Skeleton, SkeletonGroup, useApi, useAsync, useConsole, useQueryParams } from '@qodalis/console-kit';
import { MAX_LOCATION_LENGTH, getCurrentWeather, getWeatherForecast, type CurrentWeather, type ForecastDay } from './api';
import { configHref, conditionIcon, localDate } from './conditions';
import { NONE, weatherUnits } from './format';
import { useI18n } from './i18n';
import { readRecentPlaces, withRecentPlace, writeRecentPlaces } from './recentPlaces';

const BUTTON = 'px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const PRIMARY_BUTTON = 'px-3 py-2 text-sm font-medium bg-primary hover:bg-primary-hover text-on-primary rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const INPUT = 'w-full px-3 py-2 text-sm bg-field border border-field-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary';
const CHIP = 'px-2.5 py-1 text-xs rounded-full border border-border bg-control/60 text-text hover:bg-control-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const CARD = 'bg-surface border border-border rounded-xl';

/** The weather of a place (`?place=`; none: the weather plugin's default location): now and the next 3 days. */
export default function WeatherPage() {
  const { t } = useI18n();
  const api = useApi();
  const { hasPermission } = useConsole();
  const [params, setParams] = useQueryParams();
  const place = (params.get('place') ?? '').trim();
  const [draft, setDraft] = useState(place);
  const [recent, setRecent] = useState(readRecentPlaces);
  const inputId = useId();

  // Back/forward and recent places change the place: the field follows
  const [shownPlace, setShownPlace] = useState(place);
  if (shownPlace !== place) {
    setShownPlace(place);
    setDraft(place);
  }

  const { data, loading, error, refetch } = useAsync(async () => {
    const [current, forecast] = await Promise.all([getCurrentWeather(api, place), getWeatherForecast(api, place)]);
    if (place) {
      setRecent(prev => {
        const next = withRecentPlace(prev, place);
        writeRecentPlaces(next);
        return next;
      });
    }
    return { current, forecast };
  }, [api, place]);

  const show = (next: string) => {
    const value = next.trim();
    if (value === place) {
      refetch();
      return;
    }
    setParams(prev => {
      const query = new URLSearchParams(prev);
      if (value) query.set('place', value);
      else query.delete('place');
      return query;
    });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    show(draft);
  };

  const stale = loading && data !== null;
  const shown = error ? null : data;

  return (
    <div>
      <PageHeader
        title={t('weather.title')}
        subtitle={shown ? shown.current.location : t('weather.subtitle')}
        actions={
          <button type="button" onClick={refetch} disabled={loading} className={BUTTON}>{t('weather.refresh')}</button>
        }
      />
      <div className="p-4 sm:p-6 space-y-4 max-w-5xl">
        <form onSubmit={submit} className={`${CARD} p-4 space-y-3`} role="search">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <label htmlFor={inputId} className="text-xs font-medium text-muted">{t('weather.place')}</label>
            {hasPermission('config:read') && (
              <a href={configHref()} title={t('weather.defaultLocationHint')} className="text-xs text-accent hover:underline">
                {t('weather.defaultLocation')} ↗
              </a>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id={inputId}
              type="search"
              value={draft}
              onChange={e => setDraft(e.target.value)}
              maxLength={MAX_LOCATION_LENGTH}
              placeholder={t('weather.placeholder')}
              aria-describedby={`${inputId}-hint`}
              autoComplete="off"
              className={`${INPUT} sm:flex-1`}
            />
            {/* Blank clears the place, so Show only waits when there is nothing to show or clear */}
            <button type="submit" disabled={!draft.trim() && !place} className={PRIMARY_BUTTON}>{t('weather.show')}</button>
          </div>
          <p id={`${inputId}-hint`} className="text-[11px] text-subtle">{t('weather.placeHint')}</p>
          {recent.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span id={`${inputId}-recent`} className="text-[11px] text-subtle uppercase tracking-wide">{t('weather.recent')}</span>
              <ul aria-labelledby={`${inputId}-recent`} className="contents">
                {recent.map(name => (
                  <li key={name} className="list-none">
                    <button
                      type="button"
                      onClick={() => show(name)}
                      aria-label={t('weather.showPlace', { place: name })}
                      aria-current={name.toLowerCase() === place.toLowerCase() ? 'true' : undefined}
                      className={`${CHIP} ${name.toLowerCase() === place.toLowerCase() ? 'border-primary/60 text-heading' : ''}`}
                    >
                      {name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </form>

        {loading && !data && <WeatherSkeleton label={t('weather.loading')} />}
        {error && <ErrorState title={t('weather.error')} error={error} onRetry={refetch} />}
        {shown && (
          <div aria-busy={stale} className={`space-y-4 transition-opacity ${stale ? 'opacity-60' : ''}`}>
            <CurrentCard current={shown.current} />
            <section aria-labelledby={`${inputId}-forecast`} className="space-y-2">
              <h3 id={`${inputId}-forecast`} className="text-sm font-semibold text-heading">{t('weather.forecast')}</h3>
              {shown.forecast.days.length === 0 ? (
                <div role="status"><EmptyState className={CARD} message={t('weather.noForecast')} /></div>
              ) : (
                <ul className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {shown.forecast.days.map(day => <ForecastCard key={day.date} day={day} />)}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

/** Now: the condition and temperature, then humidity, wind, visibility and pressure. */
function CurrentCard({ current }: { current: CurrentWeather }) {
  const i18n = useI18n();
  const { t, formatDate, formatRelative } = i18n;
  const units = weatherUnits(i18n);
  const wind = current.windKmh === null ? NONE : [units.speed(current.windKmh), current.windDirection].filter(Boolean).join(' ');
  const metrics: Array<[string, string]> = [
    [t('weather.humidity'), units.percent(current.humidity)],
    [t('weather.wind'), wind],
    [t('weather.visibility'), units.distance(current.visibilityKm)],
    [t('weather.pressure'), units.pressure(current.pressureHpa)],
  ];
  return (
    <section aria-label={`${t('weather.now')}: ${current.location}`} className={`${CARD} p-4 sm:p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="text-[11px] text-subtle uppercase tracking-wide">{t('weather.now')} · {current.location}</div>
        {current.observedAt && (
          <div className="text-[11px] text-subtle" title={formatDate(current.observedAt)}>
            {t('weather.updated', { time: formatRelative(current.observedAt) })}
          </div>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3">
        <span aria-hidden className="text-5xl leading-none">{conditionIcon(current.condition)}</span>
        <div className="min-w-0">
          <div className="text-4xl font-semibold text-heading tabular-nums">{units.temperature(current.temperatureC)}</div>
          <div className="text-sm text-text mt-0.5">{current.condition ?? NONE}</div>
          {current.feelsLikeC !== null && (
            <div className="text-xs text-muted mt-0.5">{t('weather.feelsLike', { value: units.temperature(current.feelsLikeC) })}</div>
          )}
        </div>
      </div>
      <dl className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
        {metrics.map(([label, value]) => (
          <div key={label} className="rounded-lg bg-control/40 border border-border/60 px-3 py-2 min-w-0">
            <dt className="text-[11px] text-subtle uppercase tracking-wide">{label}</dt>
            <dd className="text-sm font-medium text-heading tabular-nums mt-0.5 truncate">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** One forecast day: its date, condition, high and low, chance of rain. */
function ForecastCard({ day }: { day: ForecastDay }) {
  const i18n = useI18n();
  const { t, formatDate } = i18n;
  const units = weatherUnits(i18n);
  const date = localDate(day.date);
  return (
    <li className={`${CARD} p-4 list-none`}>
      <div className="text-xs font-medium text-heading">
        {date ? formatDate(date, { weekday: 'long', day: 'numeric', month: 'short' }) : day.date}
      </div>
      <div className="mt-2 flex items-center gap-3">
        <span aria-hidden className="text-3xl leading-none">{conditionIcon(day.condition)}</span>
        <span className="text-sm text-text min-w-0">{day.condition ?? NONE}</span>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
        <div>
          <dt className="text-subtle">{t('weather.high')}</dt>
          <dd className="text-heading font-medium tabular-nums">{units.temperature(day.maxC)}</dd>
        </div>
        <div>
          <dt className="text-subtle">{t('weather.low')}</dt>
          <dd className="text-heading font-medium tabular-nums">{units.temperature(day.minC)}</dd>
        </div>
        <div>
          <dt className="text-subtle" title={t('weather.rain')}>💧<span className="sr-only">{t('weather.rain')}</span></dt>
          <dd className="text-heading font-medium tabular-nums">{units.percent(day.rain)}</dd>
        </div>
      </dl>
    </li>
  );
}

/** The page's shape while the first answer loads. */
function WeatherSkeleton({ label }: { label: string }) {
  return (
    <SkeletonGroup label={label} className="space-y-4">
      <div className={`${CARD} p-4 sm:p-5`}>
        <Skeleton className="h-3 w-40" />
        <div className="mt-3 flex items-center gap-5">
          <Skeleton className="h-12 w-12 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-3.5 w-32" />
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-12 rounded-lg" />)}
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className={`${CARD} p-4 space-y-3`}>
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-3 w-full" />
          </div>
        ))}
      </div>
    </SkeletonGroup>
  );
}
