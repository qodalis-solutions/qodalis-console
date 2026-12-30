import { lazy, Suspense, useRef, useState, type CSSProperties } from 'react';
import { Outlet, useLocation } from 'react-router';
import Sidebar from '../components/Sidebar';
import NavDrawer from '../components/NavDrawer';
import ErrorBoundary from '../components/ErrorBoundary';
import CommandPalette from '../components/CommandPalette';
import AppLogo from '../components/AppLogo';
import AccountMenu from '../components/AccountMenu';
import type { PanelReserve } from '../components/cliPanelPrefs';
import CliPanelBoundary from '../components/CliPanelBoundary';
import { useShowCliPanel } from '../components/useCanUseCliPanel';
import { PanelButtons, PanelHost, PanelsProvider, usePanels } from '../components/ExtensionPanels';
import RestartBanner from '../components/RestartBanner';
import MaintenanceBanner from '../components/MaintenanceBanner';
import IdentityErrorNotice from '../components/IdentityErrorNotice';
import { RestartProvider, useRestart } from '../context/RestartContext';
import { NotificationsProvider } from '../context/NotificationsContext';
import NotificationBell from '../components/NotificationBell';
import { openCommandPalette } from '../components/commandPaletteEvents';
import { NAV_DRAWER_ID, navItemFor, navItemText, navItems } from '../components/navItems';
import { useVisibleNavItems } from '../hooks/useVisibleNavItems';
import { MenuBadgesProvider } from '../hooks/useMenuBadges';
import { useAppName } from '../hooks/useAppName';
import { DESKTOP_NAV_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import { useI18n } from '../i18n';
import { useSidebarShortcut } from '../components/sidebarPrefs';
import { pageKey } from './pageKey';
import { isEmbedded } from '@qodalis/console-kit';

// The CLI (xterm.js and the engine) is a chunk of its own, loaded on the first page that shows the panel
const ConsoleCliPanel = lazy(() => import('../components/ConsoleCliPanel'));

/**
 * The layout with the server's restarts (the banner, the confirmation and the overlay while it restarts) and its
 * notifications (the bell).
 */
export default function ConsoleLayout() {
  return (
    <RestartProvider>
      <NotificationsProvider>
        <MenuBadgesProvider>
          <PanelsProvider>
            <Layout />
          </PanelsProvider>
        </MenuBadgesProvider>
      </NotificationsProvider>
    </RestartProvider>
  );
}

/** A page opened as a frame of another page (`?embed=1`, same origin): the page alone, without the Console's own chrome. */
function EmbeddedLayout() {
  const location = useLocation();
  const { generation } = useRestart();
  return (
    <main className="h-dvh min-w-0 overflow-y-auto" data-testid="embedded-layout">
      <ErrorBoundary key={`${pageKey(location.pathname)}#${generation}`} variant="page" resetKeys={[location.pathname]}>
        <Outlet />
      </ErrorBoundary>
    </main>
  );
}

function Layout() {
  return isEmbedded() ? <EmbeddedLayout /> : <FullLayout />;
}

function FullLayout() {
  const location = useLocation();
  // Grows when the server came back from a restart: the page mounts again and loads its data anew
  const { generation } = useRestart();
  const { t } = useI18n();
  const appName = useAppName();
  // Wide screens show the sidebar; phones and tablets a top bar whose menu button opens the navigation drawer
  const desktop = useMediaQuery(DESKTOP_NAV_QUERY, true);
  // Ctrl+B / ⌘B collapses the sidebar to its icon rail (wide screens only)
  useSidebarShortcut(desktop);
  const menuButton = useRef<HTMLButtonElement>(null);
  /**
   * The drawer remembers the path it was opened on, so navigating anywhere (a link, the command palette) closes
   * it; so does growing the window to the desktop layout.
   */
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const menuOpen = !desktop && openedOn === location.pathname;
  const closeMenu = () => setOpenedOn(null);
  // A page the user may not open (a direct visit) still has its title
  // The CLI panel (hidden to its tab at first) on every page but the Terminal page, which has its own terminal
  const showPanel = useShowCliPanel(location.pathname);
  const [reserve, setReserve] = useState<PanelReserve>({ side: 'bottom', px: 0 });
  // The panel is fixed to an edge: the page leaves that much room so it never covers content
  const cliReserve: CSSProperties | undefined = showPanel && reserve.px > 0
    ? { [`padding${reserve.side[0].toUpperCase()}${reserve.side.slice(1)}`]: reserve.px }
    : undefined;
  // A side panel (the assistant) is a column at the right edge on a wide screen: the page leaves its width free. A phone shows it full screen.
  const sidePanel = usePanels();
  const reserveStyle: CSSProperties | undefined = desktop && sidePanel.open
    ? { ...cliReserve, paddingRight: (typeof cliReserve?.paddingRight === 'number' ? cliReserve.paddingRight : 0) + sidePanel.width }
    : cliReserve;
  const page = navItemFor(location.pathname, useVisibleNavItems({ includeHidden: true })) ?? navItemFor(location.pathname, navItems);

  return (
    <div className="flex min-h-screen" style={reserveStyle}>
      {desktop && <Sidebar />}
      <div className="flex-1 min-w-0 flex flex-col">
        {!desktop && (
          <header className="sticky top-0 z-20 bg-sidebar border-b border-border pt-[env(safe-area-inset-top)] pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))]">
            <div className="flex items-center gap-2 h-14">
              <button
                ref={menuButton}
                type="button"
                onClick={() => setOpenedOn(menuOpen ? null : location.pathname)}
                aria-label={t('nav.openMenu')}
                aria-expanded={menuOpen}
                aria-controls={NAV_DRAWER_ID}
                aria-haspopup="dialog"
                className="w-11 h-11 shrink-0 flex items-center justify-center rounded-lg text-xl text-text hover:bg-control transition-colors"
              >
                <span aria-hidden>☰</span>
              </button>
              <AppLogo size={24} />
              <div className="flex-1 min-w-0 leading-tight">
                <div className="text-[11px] text-subtle truncate">{appName}</div>
                <div className="font-semibold text-heading truncate">{page ? navItemText(page, t) : appName}</div>
              </div>
              <button
                type="button"
                onClick={openCommandPalette}
                aria-label={t('components.paletteOpen')}
                className="w-11 h-11 shrink-0 flex items-center justify-center rounded-lg text-muted hover:text-text hover:bg-control transition-colors"
              >
                <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-4-4" />
                </svg>
              </button>
              <PanelButtons compact />
              <NotificationBell compact />
              <AccountMenu compact />
            </div>
          </header>
        )}
        <RestartBanner />
        <MaintenanceBanner />
        <main className="flex-1 min-w-0 overflow-y-auto pb-[env(safe-area-inset-bottom)]">
          {/* A page that fails keeps the navigation usable; navigating (or a restart) resets it. A plugin page navigating below its own path stays mounted. */}
          <ErrorBoundary key={`${pageKey(location.pathname)}#${generation}`} variant="page" resetKeys={[location.pathname]}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
      {!desktop && <NavDrawer open={menuOpen} onClose={closeMenu} returnFocusTo={menuButton} />}
      <PanelHost desktop={desktop} cliReserve={showPanel ? reserve : undefined} />
      <CommandPalette />
      <IdentityErrorNotice />
      {showPanel && (
        <CliPanelBoundary>
          <Suspense fallback={null}><ConsoleCliPanel onReserve={setReserve} /></Suspense>
        </CliPanelBoundary>
      )}
    </div>
  );
}
