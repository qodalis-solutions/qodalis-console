/** How the viewer left the panel (shown or hidden, collapsed, size, side), kept in this browser. */
export const CLI_PANEL_STATE_KEY = 'qd_admin_cli_panel_state';

/** `floating` is a free window (3.7): it covers the page and takes no room from it. */
export type CliPanelSide = 'bottom' | 'top' | 'left' | 'right' | 'floating';

export interface CliPanelState {
  /** The first visit leaves the panel hidden: only its small tab shows. */
  hidden: boolean;
  collapsed: boolean;
  height: number;
  width: number;
  position: CliPanelSide;
}

export const DEFAULT_CLI_PANEL_STATE: CliPanelState = { hidden: true, collapsed: false, height: 360, width: 480, position: 'bottom' };

const SIDES: readonly CliPanelSide[] = ['bottom', 'top', 'left', 'right', 'floating'];
const size = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback);

/** The saved state; anything missing or malformed (and blocked storage) falls back to the defaults. */
export function readCliPanelState(): CliPanelState {
  try {
    const raw = JSON.parse(localStorage.getItem(CLI_PANEL_STATE_KEY) ?? 'null') as Partial<CliPanelState> | null;
    if (!raw || typeof raw !== 'object') return DEFAULT_CLI_PANEL_STATE;
    const d = DEFAULT_CLI_PANEL_STATE;
    return {
      hidden: typeof raw.hidden === 'boolean' ? raw.hidden : d.hidden,
      collapsed: typeof raw.collapsed === 'boolean' ? raw.collapsed : d.collapsed,
      height: size(raw.height, d.height),
      width: size(raw.width, d.width),
      position: SIDES.includes(raw.position as CliPanelSide) ? (raw.position as CliPanelSide) : d.position,
    };
  } catch {
    return DEFAULT_CLI_PANEL_STATE;
  }
}

/** Remembers a change of the panel's state (merged into the saved one). */
export function saveCliPanelState(change: Partial<CliPanelState>): void {
  try {
    localStorage.setItem(CLI_PANEL_STATE_KEY, JSON.stringify({ ...readCliPanelState(), ...change }));
  } catch {
    // Storage unavailable: the panel keeps working, it just starts hidden next time
  }
}

/** Height of the panel's header: all that shows of a collapsed panel. */
export const CLI_PANEL_HEADER_PX = 48;

export interface PanelReserve {
  side: Exclude<CliPanelSide, 'floating'>;
  px: number;
}

/** The room a panel in `state` takes from the page (nothing while only its tab shows). */
export function panelReserve(state: CliPanelState): PanelReserve {
  if (state.position === 'floating') return { side: 'bottom', px: 0 };
  const horizontal = state.position === 'left' || state.position === 'right';
  const px = state.hidden ? 0 : state.collapsed ? CLI_PANEL_HEADER_PX : horizontal ? state.width : state.height;
  return { side: state.position, px };
}


/** The docked side a hidden panel's tab sits on: a panel left floating hides to the bottom edge (CLI 3.7). */
export function tabSide(position: CliPanelSide): Exclude<CliPanelSide, 'floating'> {
  return position === 'floating' ? 'bottom' : position;
}
