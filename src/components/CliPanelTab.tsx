import type { CSSProperties } from 'react';
import { resolvePanelTheme } from '@qodalis/cli-core';
import type { ConsoleTheme } from '@qodalis/console-kit';
import { getBranding } from '../branding';
import type { CliPanelSide } from './cliPanelPrefs';

/**
 * The small tab of a hidden CLI panel, drawn by the Console itself so the terminal's code (xterm, the CLI, its modules)
 * is not fetched before someone opens it. It is the button `CliPanel` from `@qodalis/react-cli` renders for a hidden
 * panel (same classes, data attributes, colors, title and icons: its stylesheet styles both), so the real panel
 * can take over with nothing to see. Keep it in step with `CliPanel` when the CLI's panel changes its tab.
 */
const SHOW_CLI_TITLE = 'Show CLI';
const DEFAULT_TITLE = 'CLI';

/** The docked side a hidden panel's tab sits on: a panel left floating hides to the bottom edge (CLI 3.7). */
export function tabSide(position: CliPanelSide): Exclude<CliPanelSide, 'floating'> {
  return position === 'floating' ? 'bottom' : position;
}

const CHEVRON: Record<Exclude<CliPanelSide, 'floating'>, string> = {
  top: '6 9 12 15 18 9',
  left: '9 18 15 12 9 6',
  right: '15 6 9 12 15 18',
  bottom: '18 15 12 9 6 15',
};

/** The panel's theme styles for the Console's scheme: custom properties as they are, the rest in camelCase. */
function themeStyles(scheme: ConsoleTheme): CSSProperties {
  const styles: Record<string, string> = resolvePanelTheme(scheme, scheme === 'dark').styles;
  return Object.fromEntries(
    Object.entries(styles).map(([key, value]) => [key.startsWith('--') ? key : key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()), value]),
  ) as CSSProperties;
}

const SVG = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export default function CliPanelTab({ position, scheme, onOpen }: { position: CliPanelSide; scheme: ConsoleTheme; onOpen: () => void }) {
  const side = tabSide(position);
  const title = getBranding().cli?.name?.trim() || DEFAULT_TITLE;
  return (
    <button
      className="cli-panel-hide-tab"
      data-position={side}
      data-hide-align="center"
      style={themeStyles(scheme)}
      title={SHOW_CLI_TITLE}
      onClick={onOpen}
    >
      <svg className="cli-panel-hide-tab-icon" {...SVG} width="16" height="16" strokeWidth="2">
        <polyline points="4 17 10 11 4 5" />
        <line x1="12" y1="19" x2="20" y2="19" />
      </svg>
      <span className="cli-panel-hide-tab-label">{title}</span>
      <svg className="cli-panel-hide-tab-arrow" {...SVG} width="14" height="14" strokeWidth="2.5">
        <polyline points={CHEVRON[side]} />
      </svg>
    </button>
  );
}
