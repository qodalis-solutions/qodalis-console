// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';

let embedded = false;
vi.mock('@qodalis/console-kit', async importOriginal => ({ ...(await importOriginal<object>()), isEmbedded: () => embedded }));
vi.mock('../components/Sidebar', () => ({ default: () => <nav data-testid="sidebar" /> }));
vi.mock('../components/NavDrawer', () => ({ default: () => null }));
vi.mock('../components/CommandPalette', () => ({ default: () => <div data-testid="palette" /> }));
vi.mock('../components/AccountMenu', () => ({ default: () => null }));
vi.mock('../components/NotificationBell', () => ({ default: () => <div data-testid="bell" /> }));
vi.mock('../components/RestartBanner', () => ({ default: () => <div data-testid="restart-banner" /> }));
vi.mock('../components/MaintenanceBanner', () => ({ default: () => <div data-testid="maintenance-banner" /> }));
vi.mock('../components/IdentityErrorNotice', () => ({ default: () => <div data-testid="identity-notice" /> }));
vi.mock('../components/CliPanelBoundary', () => ({ default: () => <div data-testid="cli-panel" /> }));
vi.mock('../components/useCanUseCliPanel', () => ({ useShowCliPanel: () => true }));
vi.mock('../components/sidebarPrefs', () => ({ useSidebarShortcut: () => undefined }));
vi.mock('../hooks/useVisibleNavItems', () => ({ useVisibleNavItems: () => [] }));
vi.mock('../hooks/useAppName', () => ({ useAppName: () => 'Console' }));
vi.mock('../hooks/useMenuBadges', () => ({ MenuBadgesProvider: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../context/NotificationsContext', () => ({ NotificationsProvider: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../context/RestartContext', () => ({ RestartProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>, useRestart: () => ({ generation: 0 }) }));
vi.mock('../i18n', () => ({ useI18n: () => ({ t: (k: string) => k }) }));

import ConsoleLayout from './ConsoleLayout';

afterEach(cleanup);

const mount = () =>
  render(
    <MemoryRouter initialEntries={['/x/flows/new']}>
      <Routes>
        <Route element={<ConsoleLayout />}>
          <Route path="x/flows/new" element={<p>the flow editor</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );

describe('ConsoleLayout', () => {
  it('shows the sidebar, the banners, the palette and the CLI bar around a page', () => {
    embedded = false;
    mount();
    expect(screen.getByText('the flow editor')).toBeTruthy();
    for (const id of ['sidebar', 'palette', 'restart-banner', 'identity-notice', 'cli-panel']) expect(screen.getByTestId(id)).toBeTruthy();
  });

  it('shows only the page when it is embedded in a frame (?embed=1)', () => {
    embedded = true;
    mount();
    expect(screen.getByTestId('embedded-layout')).toBeTruthy();
    expect(screen.getByText('the flow editor')).toBeTruthy();
    for (const id of ['sidebar', 'palette', 'restart-banner', 'maintenance-banner', 'identity-notice', 'cli-panel', 'bell']) expect(screen.queryByTestId(id)).toBeNull();
  });
});
