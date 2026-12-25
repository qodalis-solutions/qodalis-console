import { resolvePanelTheme } from '@qodalis/cli-core';
import { TERMINAL_FONT, terminalTokenColors, type ConsoleTheme } from '@qodalis/console-kit';

export { TERMINAL_FONT };

type TerminalColors = ReturnType<typeof resolvePanelTheme>['terminal'];

/**
 * The terminal colors for the Console's scheme: the CLI's `default` theme on dark; on light its `light` theme with
 * the Console's tokens over it (when the document has them: before the theme is applied, the CLI's colors).
 * Cyan stays the CLI's: its light cyans already pass 4.5:1 on the surface token.
 */
export function terminalTheme(scheme: ConsoleTheme): TerminalColors {
  const base = resolvePanelTheme(scheme, scheme === 'dark').terminal;
  if (scheme !== 'light') return base;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { cyan, brightCyan, ...colors } = terminalTokenColors('light');
  return { ...base, ...colors };
}
