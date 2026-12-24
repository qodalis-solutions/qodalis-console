import { resolvePanelTheme } from '@qodalis/cli-core';
import type { ConsoleTheme } from '@qodalis/console-kit';

type TerminalColors = ReturnType<typeof resolvePanelTheme>['terminal'];

/**
 * Light scheme: the terminal colors taken from the Console's theme tokens, so the terminal sits on the same surface
 * as the cards around it and its text and status colors are the ones checked for contrast (kit `contrast.test.ts`).
 * Colors left out (cyan, the selection) stay the CLI's.
 */
const LIGHT_TOKENS: Partial<Record<keyof TerminalColors, string>> = {
  background: 'surface',
  cursorAccent: 'surface',
  foreground: 'text',
  cursor: 'primary',
  black: 'text',
  brightBlack: 'subtle',
  white: 'muted',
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
};

/**
 * Terminal font: the platform's monospace UI font (SF Mono, Menlo, Consolas, ...). xterm's own default is Courier
 * New, which is thin and hard to read on a light background.
 */
export const TERMINAL_FONT = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", "DejaVu Sans Mono", monospace';

/**
 * The terminal colors for the Console's scheme: the CLI's `default` theme on dark; on light its `light` theme with
 * the Console's tokens over it (when the document has them: before the theme is applied, the CLI's colors).
 */
export function terminalTheme(scheme: ConsoleTheme): TerminalColors {
  const base = resolvePanelTheme(scheme, scheme === 'dark').terminal;
  if (scheme !== 'light' || typeof document === 'undefined') return base;
  const css = getComputedStyle(document.documentElement);
  const colors: Record<string, string> = {};
  for (const [key, token] of Object.entries(LIGHT_TOKENS)) {
    const value = css.getPropertyValue(`--qcli-${token}`).trim();
    if (value) colors[key] = value;
  }
  return { ...base, ...colors };
}
