/** The most code points an address may have (as in the engine). */
export const MAX_ADDRESS = 2000;

export type AddressProblem = 'empty' | 'invalid' | 'long';

/**
 * Checks a link address with the engine's rules: `http://`, `https://`, `mailto:` or `tel:` (any letter case) and at least one
 * more character; or `/` not followed by `/` or `\`; or `#`; no character at or below U+0020 and no U+007F; at most 2000 code points.
 */
export function addressProblem(url: string): AddressProblem | null {
  if (url === '') return 'empty';
  for (let i = 0; i < url.length; i++) {
    const c = url.charCodeAt(i);
    if (c <= 0x20 || c === 0x7f) return 'invalid';
  }
  let ok: boolean;
  if (url.startsWith('#')) ok = true;
  else if (url.startsWith('/')) ok = url[1] !== '/' && url[1] !== '\\';
  else {
    const m = /^(https?:\/\/|mailto:|tel:)/i.exec(url);
    ok = m !== null && url.length > m[0].length;
  }
  if (!ok) return 'invalid';
  return [...url].length > MAX_ADDRESS ? 'long' : null;
}

/** The address pattern of an item page: its path is `<parent>/[key]`, its rows are at `<parent>/<key>`. */
export const itemAddress = (path: string): string => path.replace(/\[key\]$/, '<key>');
