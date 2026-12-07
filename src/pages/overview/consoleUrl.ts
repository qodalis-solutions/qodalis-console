/** The full address of a Console path (with the Console's base), for a new tab. */
export function consoleUrl(path: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/+$/, '');
  return `${window.location.origin}${base}${path}`;
}
