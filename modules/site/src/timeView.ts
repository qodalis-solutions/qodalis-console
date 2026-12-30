/** A date as "3 days ago" in the language (`Intl.RelativeTimeFormat`), "just now" (`justNow`, the language's own text) within the last 45 seconds; a date further than a year back or ahead is the date itself, as the caller formats it. */
export function relativeTime(iso: string, now: number, locale: string, justNow?: string): string | null {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return null;
  const seconds = Math.round((then - now) / 1000);
  const abs = Math.abs(seconds);
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (abs < 45) return justNow ?? formatter.format(0, 'second');
  if (abs < 3600) return formatter.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return formatter.format(Math.round(seconds / 3600), 'hour');
  if (abs < 86400 * 30) return formatter.format(Math.round(seconds / 86400), 'day');
  if (abs < 86400 * 365) return formatter.format(Math.round(seconds / (86400 * 30)), 'month');
  return null;
}
