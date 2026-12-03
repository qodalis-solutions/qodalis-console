/** The places looked up in this browser, the latest first (localStorage; storage may be unavailable). */
export const RECENT_KEY = 'qcli.weather.recent';
export const MAX_RECENT = 5;

/** The remembered places; none when storage is unavailable or holds something else. */
export function readRecentPlaces(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((p): p is string => typeof p === 'string' && p.trim() !== '').slice(0, MAX_RECENT)
      : [];
  } catch {
    return [];
  }
}

/** `place` first, without an earlier copy (any case), at most {@link MAX_RECENT}. */
export function withRecentPlace(places: readonly string[], place: string): string[] {
  const name = place.trim();
  if (!name) return [...places];
  const key = name.toLowerCase();
  return [name, ...places.filter(p => p.toLowerCase() !== key)].slice(0, MAX_RECENT);
}

/** Stores the list; kept for this visit only when storage is unavailable. */
export function writeRecentPlaces(places: readonly string[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(places));
  } catch {
    // Private mode or blocked storage
  }
}
