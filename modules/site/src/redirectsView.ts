export const MAX_PATH = 300;

export type PathProblem = 'required' | 'start' | 'double' | 'space' | 'long' | 'root' | 'url';

/** The path a redirect comes from: starts with `/`, no `//`, no spaces, at most 300 characters, and not the home page. */
export function validateFromPath(value: string): PathProblem | null {
  const text = value;
  if (text.trim() === '') return 'required';
  if (!text.startsWith('/')) return 'start';
  if (/\s/.test(text)) return 'space';
  if (text.includes('//')) return 'double';
  if ([...text].length > MAX_PATH) return 'long';
  if (text === '/') return 'root';
  return null;
}

/** Where a redirect goes: a path as above (the home page is fine) or an absolute http(s) address. */
export function validateToPath(value: string): PathProblem | null {
  if (value.trim() === '') return 'required';
  if (/^https?:\/\//i.test(value)) {
    if (/\s/.test(value)) return 'space';
    if ([...value].length > MAX_PATH) return 'long';
    try {
      const url = new URL(value);
      return url.hostname ? null : 'url';
    } catch {
      return 'url';
    }
  }
  if (!value.startsWith('/')) return 'start';
  if (/\s/.test(value)) return 'space';
  if (value.includes('//')) return 'double';
  if ([...value].length > MAX_PATH) return 'long';
  return null;
}
