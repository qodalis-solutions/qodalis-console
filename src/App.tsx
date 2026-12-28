import ErrorBoundary from './components/ErrorBoundary';
import CacheRedirect from './pages/system/CacheRedirect';
import ConfigRedirect from './pages/system/ConfigRedirect';
import MovedToSystem from './pages/system/MovedToSystem';
import { Routes, Route, Navigate, useLocation } from 'react-router';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ExtensionsProvider } from './context/ExtensionsContext';
import { WebSocketProvider } from './context/WebSocketContext';
import LoginPage from './pages/login/LoginPage';
import LinkPage from './pages/link/LinkPage';
import ConsoleLayout from './layouts/ConsoleLayout';
import OverviewPage from './pages/overview/OverviewPage';
import ExtensionPage from './pages/extension/ExtensionPage';
import PageSkeleton, { AppSkeleton } from './components/PageSkeleton';
import SignInFromLinkPage from './pages/access/SignInFromLinkPage';
import { usePendingHandoff } from './pages/access/usePendingHandoff';
import NoServerAccessPage from './pages/access/NoServerAccessPage';
import { lazy, Suspense, type ReactNode } from 'react';

// Overview (the landing page) and plugins' pages are in the main bundle; the other pages load on
// first visit, the terminal with the CLI and its language packs.
const CommandsPage = lazy(() => import('./pages/commands/CommandsPage'));
const PluginsPage = lazy(() => import('./pages/plugins/PluginsPage'));
const PluginDetailsPage = lazy(() => import('./pages/plugins/PluginDetailsPage'));
const EventsPage = lazy(() => import('./pages/events/EventsPage'));
const EventTypePage = lazy(() => import('./pages/events/type/TypePage'));
const EventSubscriberPage = lazy(() => import('./pages/events/subscriber/SubscriberPage'));
const SystemPage = lazy(() => import('./pages/system/SystemPage'));
const LogsPage = lazy(() => import('./pages/logs/LogsPage'));
const TerminalPage = lazy(() => import('./pages/terminal/TerminalPage'));
const NotificationsPage = lazy(() => import('./pages/notifications/NotificationsPage'));

/** A lazily loaded page, with a page skeleton while its code loads. */
function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<PageSkeleton />}>{children}</Suspense>;
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <AppSkeleton />;
  // The page that was asked for travels with the redirect: signing in (also with a provider) returns to it
  if (!user) {
    // A provider sign-in that failed lands on the page asked for (`?identityError=…`): the sign-in page tells it
    const failed = new URLSearchParams(location.search).has('identityError');
    if (failed) return <Navigate to={`/login${location.search}`} replace state={{ from: location.pathname }} />;
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  return <>{children}</>;
}

/** The Console's old routes of pages that plugins' modules now serve (docs/extensions.md). */
const MOVED_PAGES = ['jobs', 'audit', 'filesystem', 'data-explorer'] as const;

/** Sends an old route (`/jobs/<id>?q=…`) to the module's page (`/x/jobs/<id>?q=…`). */
function MovedPage({ id }: { id: (typeof MOVED_PAGES)[number] }) {
  const { pathname, search, hash } = useLocation();
  const rest = pathname.replace(new RegExp(`^/${id}`), '');
  return <Navigate to={`/x/${id}${rest}${search}${hash}`} replace />;
}

function AppRoutes() {
  const { user, loading } = useAuth();
  const handoff = usePendingHandoff();
  // A token from a link nobody asked for: the person decides first (nothing else renders, nothing is stored)
  if (handoff && !loading) return <SignInFromLinkPage key={handoff.id} handoff={handoff} />;
  // The server lets this account in but not use it: a message, no navigation, no terminal, no sockets
  if (user?.serverAccess === false) return <NoServerAccessPage />;
  return (
    // One events socket for the whole app, above the routes: route changes never re-create it.
    <WebSocketProvider enabled={user !== null}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        {/* Any user of the server approves a terminal's link here, not only Console admins */}
        <Route path="/link" element={<LinkPage />} />
        <Route
          element={
            <RequireAuth>
              <ExtensionsProvider>
                <ConsoleLayout />
              </ExtensionsProvider>
            </RequireAuth>
          }
        >
          <Route index element={<OverviewPage />} />
          <Route path="commands" element={<Lazy><CommandsPage /></Lazy>} />
          <Route path="plugins" element={<Lazy><PluginsPage /></Lazy>} />
          <Route path="plugins/:id" element={<Lazy><PluginDetailsPage /></Lazy>} />
          {MOVED_PAGES.map(id => <Route key={id} path={`${id}/*`} element={<MovedPage id={id} />} />)}
          <Route path="events" element={<Lazy><EventsPage /></Lazy>} />
          <Route path="events/types/:type" element={<Lazy><EventTypePage /></Lazy>} />
          <Route path="events/subscribers/:key" element={<Lazy><EventSubscriberPage /></Lazy>} />
          <Route path="system/:tab?" element={<Lazy><SystemPage /></Lazy>} />
          {/* API tokens embeds its module: the module's own path follows the tab */}
          <Route path="system/:tab/*" element={<Lazy><SystemPage /></Lazy>} />
          <Route path="cache" element={<CacheRedirect />} />
          <Route path="config" element={<ConfigRedirect />} />
          {/* Connections, Secrets and API tokens are tabs of System; their old addresses keep working */}
          <Route path="connections/*" element={<MovedToSystem tab="connections" from="/connections" />} />
          <Route path="secrets/*" element={<MovedToSystem tab="secrets" from="/secrets" />} />
          <Route path="tokens/*" element={<MovedToSystem tab="tokens" from="/tokens" />} />
          <Route path="x/tokens/*" element={<MovedToSystem tab="tokens" from="/x/tokens" />} />
          <Route path="logs" element={<Lazy><LogsPage /></Lazy>} />
          <Route path="terminal" element={<Lazy><TerminalPage /></Lazy>} />
          <Route path="notifications" element={<Lazy><NotificationsPage /></Lazy>} />
          {/* Pages plugins add (docs/extensions.md) */}
          <Route path="x/:id/*" element={<ExtensionPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </WebSocketProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary variant="page">
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </ErrorBoundary>
  );
}
