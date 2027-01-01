import { describe, expect, it } from 'vitest';
import { DEFAULT_CLI_PANEL_STATE, panelReserve } from './cliPanelPrefs';

describe('panelReserve', () => {
  it('takes the height of a bottom panel and nothing while it is hidden', () => {
    expect(panelReserve({ ...DEFAULT_CLI_PANEL_STATE, hidden: false })).toEqual({ side: 'bottom', px: 360 });
    expect(panelReserve(DEFAULT_CLI_PANEL_STATE).px).toBe(0);
  });

  it('takes the width of a side panel', () => {
    expect(panelReserve({ ...DEFAULT_CLI_PANEL_STATE, hidden: false, position: 'left' })).toEqual({ side: 'left', px: 480 });
  });

  it('takes no room for a floating window', () => {
    expect(panelReserve({ ...DEFAULT_CLI_PANEL_STATE, hidden: false, position: 'floating' }).px).toBe(0);
  });
});
