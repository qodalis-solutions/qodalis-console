import { resolvePanelTheme } from '@qodalis/cli-core';
import type { ConsoleTheme } from '@qodalis/console-kit';

/** The CLI's own light or dark terminal colors (its `light` and `default` themes) for the dashboard's scheme. */
export function terminalTheme(scheme: ConsoleTheme) {
  return resolvePanelTheme(scheme, scheme === 'dark').terminal;
}
