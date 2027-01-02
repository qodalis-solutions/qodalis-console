// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { CliConfigProvider, CliPanel } from '@qodalis/react-cli';
import CliPanelTab from './CliPanelTab';
import type { CliPanelSide } from './cliPanelPrefs';

// xterm.js needs a real browser; the hidden panel never creates a terminal
vi.mock('@xterm/xterm', () => ({ Terminal: class {} }));
vi.mock('@xterm/addon-serialize', () => ({ SerializeAddon: class {} }));

afterEach(cleanup);

/** The tab is drawn by the Console so the terminal's code can wait: it must stay the one `CliPanel` draws for a hidden panel. */
describe('CliPanelTab', () => {
  for (const scheme of ['dark', 'light'] as const) {
    for (const position of ['bottom', 'top', 'left', 'right', 'floating'] as CliPanelSide[]) {
      it(`is the tab of the real CLI 3.7 hidden panel (${scheme}, ${position})`, () => {
        const real = render(
          <CliConfigProvider options={{}} services={{}}>
            <CliPanel modules={[]} options={{ isHidden: true, isCollapsed: true, position, hideable: true, closable: false, resizable: true, theme: scheme }} position={position} />
          </CliConfigProvider>,
        );
        const realTab = real.container.querySelector('button.cli-panel-hide-tab');
        expect(realTab).not.toBeNull();
        const realHtml = realTab!.outerHTML;
        cleanup();
        const mine = render(<CliPanelTab position={position} scheme={scheme} onOpen={() => {}} />);
        expect(mine.container.querySelector('button')!.outerHTML).toBe(realHtml);
      });
    }
  }
});
