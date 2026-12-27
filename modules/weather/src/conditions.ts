/** A symbol for the condition text (WMO weather codes as the server words them: `Partly cloudy`, `Light rain shower`, …); decorative only. */
export function conditionIcon(condition: string | null | undefined): string {
  const text = (condition ?? '').toLowerCase();
  if (!text) return '🌡️';
  if (/thunder/.test(text)) return '⛈️';
  if (/snow|sleet|blizzard|ice|hail/.test(text)) return '❄️';
  if (/rain|drizzle|shower/.test(text)) return '🌧️';
  if (/fog|mist|haze/.test(text)) return '🌫️';
  if (/mainly clear/.test(text)) return '🌤️';
  if (/partly/.test(text)) return '⛅';
  if (/cloud|overcast/.test(text)) return '☁️';
  if (/sun|clear/.test(text)) return '☀️';
  return '🌤️';
}

/** A `YYYY-MM-DD` date as a local date (not UTC midnight, which shows the day before west of Greenwich). */
export function localDate(date: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

/** The Console's Config page for the weather plugin's settings (outside the module's own pages). */
export function configHref(here = typeof window === 'undefined' ? '' : window.location.pathname): string {
  const at = here.indexOf('/x/');
  const base = at === -1 ? '' : here.slice(0, at);
  return `${base}/system/config?${new URLSearchParams({ provider: 'weather' })}`;
}
