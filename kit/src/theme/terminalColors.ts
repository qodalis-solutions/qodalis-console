import { withAlpha } from './contrast';

/**
 * Terminal font: the platform's monospace UI font (SF Mono, Menlo, Consolas, ...). xterm's own default is Courier
 * New, which is thin and hard to read on a light background.
 */
export const TERMINAL_FONT = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", "DejaVu Sans Mono", monospace';

type Scheme = 'light' | 'dark';

/** The ANSI colors and the page colors shared by both schemes, as xterm theme key -> token (CSS name). */
const COMMON: Record<string, string> = {
  foreground: 'text',
  cursor: 'primary',
  brightWhite: 'heading',
  red: 'error',
  brightRed: 'error',
  green: 'success',
  brightGreen: 'success',
  yellow: 'warning',
  brightYellow: 'warning',
  blue: 'primary',
  brightBlue: 'primary-hover',
  magenta: 'accent',
  brightMagenta: 'accent',
  cyan: 'info',
  brightCyan: 'info',
};

const SCHEME_TOKENS: Record<Scheme, Record<string, string>> = {
  light: { ...COMMON, background: 'surface', cursorAccent: 'surface', black: 'text', brightBlack: 'subtle', white: 'muted' },
  dark: { ...COMMON, background: 'background', cursorAccent: 'background', black: 'subtle', brightBlack: 'subtle', white: 'text' },
};

/**
 * xterm theme colors taken from the Console's theme tokens (the CSS variables `--qcli-<token>`), so a terminal
 * follows the scheme and the colors are the ones checked for contrast. A color whose variable is not set is left
 * out, there is no fallback. Read from `element` (default: the document root).
 */
export function terminalTokenColors(scheme: Scheme, element?: Element): Record<string, string> {
  if (typeof document === 'undefined') return {};
  const css = getComputedStyle(element ?? document.documentElement);
  const read = (token: string) => css.getPropertyValue(`--qcli-${token}`).trim();
  const colors: Record<string, string> = {};
  for (const [key, token] of Object.entries(SCHEME_TOKENS[scheme])) {
    const value = read(token);
    if (value) colors[key] = value;
  }
  const primary = read('primary');
  if (primary) {
    try {
      colors.selectionBackground = withAlpha(primary, 0.3);
    } catch {
      // A color the contrast helper cannot read (a named color): no selection color
    }
  }
  return colors;
}
