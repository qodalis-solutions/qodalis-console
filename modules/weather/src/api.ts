import type { ExtensionApi } from '@qodalis/console-kit';

/** Current conditions (`GET /api/v1/qcli/weather/current`): metric units; null when wttr.in sent no usable value. */
export interface CurrentWeather {
  /** The place asked for, after the plugin's default location was applied. */
  query: string;
  /** `<area>, <country>`, as the `weather` command prints it. */
  location: string;
  condition: string | null;
  temperatureC: number | null;
  feelsLikeC: number | null;
  /** Percent. */
  humidity: number | null;
  windKmh: number | null;
  /** Compass point (`WSW`). */
  windDirection: string | null;
  visibilityKm: number | null;
  pressureHpa: number | null;
  /** ISO 8601 UTC: when the server received the answer. */
  observedAt: string | null;
}

/** One day of the forecast, as the `weather forecast` command shows it. */
export interface ForecastDay {
  /** `YYYY-MM-DD`, the place's own date. */
  date: string;
  condition: string | null;
  minC: number | null;
  maxC: number | null;
  /** Chance of rain in percent. */
  rain: number | null;
}

/** `GET /api/v1/qcli/weather/forecast`. */
export interface WeatherForecast {
  query: string;
  location: string;
  days: ForecastDay[];
}

export const API = '/api/v1/qcli/weather';

/** The longest place the server accepts (400 above it). */
export const MAX_LOCATION_LENGTH = 100;

/** `?location=` for a place; none (the plugin's default location) when blank. */
const query = (location: string | undefined, extra: Record<string, string> = {}) => {
  const params = new URLSearchParams(extra);
  const place = location?.trim();
  if (place) params.set('location', place);
  const text = params.toString();
  return text ? `?${text}` : '';
};

/** Current conditions of `location`, or of the plugin's default location when it is blank. */
export function getCurrentWeather(api: ExtensionApi, location?: string): Promise<CurrentWeather> {
  return api.get<CurrentWeather>(`${API}/current${query(location)}`);
}

/** The forecast of `location` (default: the plugin's default location) for 1 to 3 days. */
export function getWeatherForecast(api: ExtensionApi, location?: string, days = 3): Promise<WeatherForecast> {
  return api.get<WeatherForecast>(`${API}/forecast${query(location, days === 3 ? {} : { days: String(days) })}`);
}
