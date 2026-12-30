/** The widths the server keeps: the address a redirect comes from and the one it goes to. */
export const MAX_FROM_PATH = 400;
export const MAX_TO_PATH = 700;

export type PathProblem = 'required' | 'start' | 'double' | 'space' | 'long' | 'root' | 'url' | 'slash' | 'dots' | 'same';

/** The path a redirect comes from: starts with `/`, no `//`, no spaces, no `..` segment, no trailing slash, at most 400 characters, and not the home page. */
export function validateFromPath(value: string): PathProblem | null {
  const text = value;
  if (text.trim() === '') return 'required';
  if (!text.startsWith('/')) return 'start';
  if (/\s/.test(text)) return 'space';
  if (text.includes('//')) return 'double';
  if ([...text].length > MAX_FROM_PATH) return 'long';
  if (text === '/') return 'root';
  if (text.endsWith('/')) return 'slash';
  if (text.split('/').includes('..')) return 'dots';
  return null;
}

/** Where a redirect goes: a path as above (the home page is fine) or an absolute http(s) address. */
export function validateToPath(value: string, fromPath?: string): PathProblem | null {
  if (value.trim() === '') return 'required';
  if (/^https?:\/\//i.test(value)) {
    if (/\s/.test(value)) return 'space';
    if ([...value].length > MAX_TO_PATH) return 'long';
    try {
      const url = new URL(value);
      return url.hostname ? (value === fromPath ? 'same' : null) : 'url';
    } catch {
      return 'url';
    }
  }
  if (!value.startsWith('/')) return 'start';
  if (/\s/.test(value)) return 'space';
  if (value.includes('//')) return 'double';
  if ([...value].length > MAX_TO_PATH) return 'long';
  if (value === fromPath) return 'same';
  return null;
}
