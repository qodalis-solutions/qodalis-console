// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { resolvePanelTheme } from '@qodalis/cli-core';
import CliPanelLauncher from './CliPanelLauncher';
import { CLI_PANEL_STATE_KEY } from './cliPanelPrefs';

const loaded = { count: 0 };

// The terminal's code: a stand-in that tells when it was fetched
vi.mock('./ConsoleCliPanel', () => {
  loaded.count++;
  return {
    default: ({ onReserve }: { onReserve: (r: { side: string; px: number }) => void }) => {
      onReserve({ side: 'bottom', px: 360 });
      return <div>real panel</div>;
    },
  };
});

const state = (value: object) => localStorage.setItem(CLI_PANEL_STATE_KEY, JSON.stringify(value));

beforeEach(() => {
  localStorage.clear();
  document.documentElement.dataset.qdTheme = 'dark';
  loaded.count = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('CliPanelLauncher', () => {
  it('draws the small tab on a first visit and does not fetch the terminal', async () => {
    const onReserve = vi.fn();
    render(<CliPanelLauncher onReserve={onReserve} />);
    const tab = screen.getByRole('button', { name: 'CLI' });
    expect(tab.className).toBe('cli-panel-hide-tab');
    expect(tab.getAttribute('title')).toBe('Show CLI');
    expect(tab.getAttribute('data-position')).toBe('bottom');
    expect(tab.getAttribute('data-hide-align')).toBe('center');
    // The panel's dark colors, as custom properties on the tab
    expect(tab.style.getPropertyValue('--cli-panel-bg')).toBe(resolvePanelTheme('dark', true).styles['--cli-panel-bg']);
    expect(onReserve).toHaveBeenLastCalledWith({ side: 'bottom', px: 0 });
    await act(async () => {});
    expect(loaded.count).toBe(0);
  });

  it('follows the Console light scheme and the side the panel was left on', () => {
    document.documentElement.dataset.qdTheme = 'light';
    state({ hidden: true, position: 'right' });
    render(<CliPanelLauncher onReserve={vi.fn()} />);
    const tab = screen.getByRole('button', { name: 'CLI' });
    expect(tab.getAttribute('data-position')).toBe('right');
    expect(tab.style.getPropertyValue('--cli-panel-bg')).toBe(resolvePanelTheme('light', false).styles['--cli-panel-bg']);
  });

  it('draws a hidden panel left floating as the tab of the bottom edge, with no room reserved', () => {
    state({ hidden: true, position: 'floating' });
    const onReserve = vi.fn();
    render(<CliPanelLauncher onReserve={onReserve} />);
    expect(screen.getByRole('button', { name: 'CLI' }).getAttribute('data-position')).toBe('bottom');
    expect(onReserve).toHaveBeenLastCalledWith({ side: 'bottom', px: 0 });
  });

  it('fetches the terminal when the tab is opened, then the real panel takes over with no tab left', async () => {
    const onReserve = vi.fn();
    render(<CliPanelLauncher onReserve={onReserve} />);
    fireEvent.click(screen.getByRole('button', { name: 'CLI' }));
    // Remembered as shown and expanded: the real panel reads this and opens
    expect(JSON.parse(localStorage.getItem(CLI_PANEL_STATE_KEY)!)).toMatchObject({ hidden: false, collapsed: false });
    expect(screen.queryByRole('button', { name: 'CLI' })).toBeNull();
    // Room is reserved while the code loads
    expect(onReserve).toHaveBeenLastCalledWith({ side: 'bottom', px: 360 });
    expect(await screen.findByText('real panel')).toBeTruthy();
    expect(loaded.count).toBe(1);
    expect(screen.queryByRole('button', { name: 'CLI' })).toBeNull();
  });

  it('fetches the terminal at once for a panel the viewer left open or collapsed', async () => {
    state({ hidden: false, collapsed: false, height: 420 });
    const onReserve = vi.fn();
    render(<CliPanelLauncher onReserve={onReserve} />);
    expect(screen.queryByRole('button', { name: 'CLI' })).toBeNull();
    expect(onReserve).toHaveBeenCalledWith({ side: 'bottom', px: 420 });
    expect(await screen.findByText('real panel')).toBeTruthy();
    cleanup();
    state({ hidden: false, collapsed: true });
    render(<CliPanelLauncher onReserve={vi.fn()} />);
    expect(await screen.findByText('real panel')).toBeTruthy();
  });

  it('fetches the terminal at once for a visible floating panel, taking no room', async () => {
    state({ hidden: false, collapsed: false, position: 'floating' });
    const onReserve = vi.fn();
    render(<CliPanelLauncher onReserve={onReserve} />);
    expect(screen.queryByRole('button', { name: 'CLI' })).toBeNull();
    expect(onReserve).toHaveBeenCalledWith({ side: 'bottom', px: 0 });
    expect(await screen.findByText('real panel')).toBeTruthy();
  });

  it('gives its room back when it goes away', () => {
    const onReserve = vi.fn();
    const { unmount } = render(<CliPanelLauncher onReserve={onReserve} />);
    unmount();
    expect(onReserve).toHaveBeenLastCalledWith({ side: 'bottom', px: 0 });
  });

  it('survives blocked storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    render(<CliPanelLauncher onReserve={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'CLI' }));
    expect(screen.queryByRole('button', { name: 'CLI' })).toBeNull();
  });
});

describe('CliPanelLauncher when the terminal cannot be loaded', () => {
  it('brings the tab back so a click tries again', async () => {
    vi.resetModules();
    vi.doMock('./ConsoleCliPanel', () => {
      throw new Error('chunk failed');
    });
    const { default: Launcher } = await import('./CliPanelLauncher');
    render(<Launcher onReserve={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'CLI' }));
    await vi.waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(await screen.findByRole('button', { name: 'CLI' })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(CLI_PANEL_STATE_KEY)!)).toMatchObject({ hidden: false });
    vi.doUnmock('./ConsoleCliPanel');
  });
});
