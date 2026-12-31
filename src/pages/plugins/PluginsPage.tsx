import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import PageHeader from '../../components/PageHeader';
import Badge from '../../components/Badge';
import { useApi, type AsyncResult } from '../../hooks/useApi';
import { getInstalledPlugins, getPlugins, togglePlugin } from '../../api/plugins';
import type { InstalledPluginDto, PluginInfo } from '../../types';
import { useI18n, type MessageKey } from '../../i18n';
import { serverMessage } from '../../api/auth';
import ModuleIconView from './ModuleIconView';
import { BADGE_ROW, TITLE_ROW, VERSION_CHIP } from './InstallState';
import PluginToggle from './PluginToggle';
import { pluginPath, pluginsTab, type PluginsPageState, type PluginsTab } from './pluginPath';
import PluginCardsSkeleton from './PluginCardsSkeleton';
import MarketplaceTab, { ActionButton } from './MarketplaceTab';
import Notice from './Notice';
import { useMarketplaceActions } from './useMarketplaceActions';
import { useExtensionsChanged } from './marketplaceText';
import { canInstallConsolePlugins, getMarketplaceInstalled, pluginSettingsPath } from '../../api/marketplace';
import { isConsolePluginsProvider } from '../../api/consoleCompat';
import { getConfig } from '../../api/config';
import { extensionPath } from '../../components/navItems';
import { useExtensions } from '../../context/ExtensionsContext';
import type { InstalledServerPlugin, InstalledServerPluginStatus, MarketplaceInstalledPlugin } from '../../types';
import { CapabilityChips } from './PluginCapabilities';
import { getInstalledServerPlugins, PLUGINS_INSTALL_PERMISSION, serverPluginSettingsPath, setupUnfinished } from '../../api/serverMarketplace';
import { useServerPluginsChanged } from './serverPluginText';
import { useServerPluginActions } from './useServerPluginActions';
import { hasPluginSettings } from './pluginSettings';
import { EmptyState, ErrorState } from '@qodalis/console-kit';
import UpdatesTab from './UpdatesTab';
import PagedList from './PagedList';
import { getUpdates } from '../../api/updates';
import { NOTIFICATION_CHANGED_EVENT } from '../../api/notifications';
import { useOptionalWebSocket } from '../../context/WebSocketContext';
import { DependencySummary, NeedsDependencies } from './DependencyParts';
import { useDependencyNotifications } from './dependencyText';
import DependencyGraphTab from './DependencyGraphTab';

/** The card's link and its look: the whole card opens the details page, with a hover and a keyboard focus ring. */
const CARD_LINK = 'block h-full bg-surface border rounded-xl transition-colors hover:border-primary/50 hover:bg-control '
  + 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

function PluginCard({ plugin, onToggle }: { plugin: PluginInfo; onToggle: (id: string) => Promise<void> }) {
  const processorCount = plugin.processorCount ?? plugin.processors?.length ?? 0;
  const { t, formatNumber } = useI18n();

  return (
    // The switch is next to the link, not in it: toggling never opens the page
    <div className={`relative ${plugin.enabled ? '' : 'opacity-60 hover:opacity-80'}`}>
      <Link
        to={pluginPath(plugin.id)}
        className={`${CARD_LINK} p-4 ${plugin.enabled ? 'border-border' : 'border-border/50'}`}
      >
        <div className="flex items-start justify-between gap-3">
          <ModuleIconView icon={plugin.icon} names={[plugin.id, plugin.name]} />
          <div className="flex-1 min-w-0">
            <div className={TITLE_ROW}>
              <span className="font-semibold text-heading text-sm truncate min-w-0">{plugin.name || plugin.id}</span>
              <span className={VERSION_CHIP}>v{plugin.version}</span>
            </div>
            <p className="text-xs text-muted mt-1 line-clamp-2">{plugin.description || t('plugins.noDescription')}</p>
          </div>
          <div className="shrink-0">
            <Badge variant={plugin.enabled ? 'success' : 'neutral'} dot>
              {plugin.enabled ? t('common.enabled') : t('common.disabled')}
            </Badge>
          </div>
        </div>

        <div className="text-[11px] text-subtle mt-3 pr-12">
          <span className="text-text font-medium">{formatNumber(processorCount)}</span>
          {' '}{t('plugins.processorUnit', { count: processorCount })}
        </div>
      </Link>
      <PluginToggle enabled={plugin.enabled} onToggle={() => onToggle(plugin.id)} className="absolute bottom-4 right-4" />
    </div>
  );
}

function InstalledPluginCard({ plugin, onChanged }: { plugin: InstalledPluginDto; onChanged: () => void }) {
  const { t } = useI18n();
  const needsConfiguration = plugin.status === 'needs-configuration';
  const needsDependencies = plugin.status === 'needs-dependencies';
  const title = plugin.name || plugin.id;
  return (
    <article aria-label={title} className="flex flex-col h-full">
      <Link to={pluginPath(plugin.id)} className={`${CARD_LINK} border-border p-4 flex items-start gap-3 ${needsConfiguration || needsDependencies || plugin.settings ? 'rounded-b-none' : ''}`}>
        <ModuleIconView icon={plugin.icon} names={[plugin.id, plugin.name]} />
        <div className="flex-1 min-w-0">
          <div className={TITLE_ROW}>
            <span className="font-semibold text-heading text-sm truncate min-w-0">{title}</span>
            {plugin.version && (
              <span className={VERSION_CHIP}>v{plugin.version}</span>
            )}
          </div>
          <div className="text-[11px] text-subtle font-mono mt-0.5 truncate" title={plugin.id}>{plugin.id}</div>
          <p className="text-xs text-muted mt-1 line-clamp-2">{plugin.description || t('plugins.noDescription')}</p>
          <div className="mt-1.5"><CapabilityChips ids={plugin.capabilities} /></div>
        </div>
      </Link>
      {needsConfiguration && (
        // Outside the card's link: Configure opens the settings, not the details page
        <NeedsConfiguration title={title} missing={plugin.missing} settingsPath={serverPluginSettingsPath({ name: plugin.id, settings: plugin.settings })}
          className="border border-t-0 border-border rounded-b-xl bg-surface px-4 pb-3 pt-2" />
      )}
      {needsDependencies && (
        // Outside the card's link: Install missing installs, it does not open the details page
        <NeedsDependencies title={title} dependencies={plugin.dependencies} onChanged={onChanged}
          className="border border-t-0 border-border rounded-b-xl bg-surface px-4 pb-3 pt-2" />
      )}
      {!needsConfiguration && !needsDependencies && plugin.settings && (
        // A plugin added in code with settings: configured from here like one from the marketplace
        <div className="border border-t-0 border-border rounded-b-xl bg-surface px-4 pb-3 pt-2">
          <Link to={serverPluginSettingsPath({ name: plugin.id, settings: plugin.settings })} className={ACTION_SECONDARY}
            aria-label={t('serverMarketplace.configureOf', { title })}>
            {t('serverMarketplace.configure')}
          </Link>
        </div>
      )}
    </article>
  );
}

/** "Needs configuration": the required settings without a value and Configure, which opens them on the Config page. */
function NeedsConfiguration({ title, missing, settingsPath, className = '' }: {
  title: string;
  missing?: string[];
  settingsPath: string;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <div data-testid="needs-configuration" className={`space-y-2 ${className}`}>
      <Badge variant="warning" dot>{t('serverMarketplace.statusNeedsConfiguration')}</Badge>
      <p className="text-xs text-warning">{t('serverMarketplace.needsConfigurationHint')}</p>
      {missing && missing.length > 0 && (
        <p className="text-[11px] text-muted font-mono break-all">{t('serverMarketplace.missingSettings', { keys: missing.join(', ') })}</p>
      )}
      <Link to={settingsPath} className={ACTION_PRIMARY} aria-label={t('serverMarketplace.configureOf', { title })}>
        {t('serverMarketplace.configure')}
      </Link>
    </div>
  );
}

/**
 * A Console plugin installed from the marketplace: its page, a Marketplace badge, its settings on the Config page,
 * Update and Remove.
 */
function MarketplaceInstalledCard({ plugin, hasSettings, canInstall, busy, working, onAction }: {
  plugin: MarketplaceInstalledPlugin;
  /** It has a section in the `console-plugins` config provider. */
  hasSettings: boolean;
  canInstall: boolean;
  busy: 'install' | 'update' | 'remove' | null;
  working: boolean;
  onAction: (action: 'update' | 'remove') => void;
}) {
  const { t } = useI18n();
  const title = plugin.title || plugin.name;
  return (
    <article aria-label={title} className="bg-surface border border-border rounded-xl p-4 flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <ModuleIconView icon={plugin.icon} names={[plugin.id, plugin.name]} />
        <div className="flex-1 min-w-0">
          <div className={TITLE_ROW}>
            {plugin.id
              ? <Link to={extensionPath(plugin.id)} className="font-semibold text-heading text-sm truncate min-w-0 hover:underline">{title}</Link>
              : <span className="font-semibold text-heading text-sm truncate min-w-0">{title}</span>}
            {plugin.version && (
              <span className={VERSION_CHIP}>v{plugin.version}</span>
            )}
          </div>
          <div className="text-[11px] text-subtle font-mono mt-0.5 truncate" title={plugin.name}>{plugin.name}</div>
          {plugin.installedBy && <div className="text-[11px] text-subtle mt-0.5">{t('marketplace.installedBy', { user: plugin.installedBy })}</div>}
        </div>
      </div>
      <div className={BADGE_ROW}>
        <Badge variant="info">{t('marketplace.badge')}</Badge>
        {plugin.updateAvailable && <Badge variant="warning">{t('marketplace.updateAvailable')}</Badge>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
          {hasSettings && plugin.id ? (
            <Link to={pluginSettingsPath(plugin.id)} className={ACTION_SECONDARY} aria-label={t('serverMarketplace.configureOf', { title })}>
              {t('serverMarketplace.configure')}
            </Link>
          ) : (
            // Said, not left out: a card without Configure looked broken
            <span data-testid="no-settings" className="text-xs text-subtle">{t('marketplace.noSettings')}</span>
          )}
          {canInstall && plugin.updateAvailable && (
            <ActionButton label={t('marketplace.update')} className={ACTION_PRIMARY} busy={busy === 'update'} disabled={working}
              onClick={() => onAction('update')} />
          )}
          {canInstall && (
            <ActionButton label={t('marketplace.remove')} className={ACTION_DANGER} busy={busy === 'remove'} disabled={working}
              onClick={() => onAction('remove')} />
          )}
      </div>
    </article>
  );
}

const ACTION = 'px-3 py-1.5 text-xs rounded-lg transition-colors inline-flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const ACTION_PRIMARY = `${ACTION} bg-primary text-on-primary hover:bg-primary/90`;
const ACTION_DANGER = `${ACTION} bg-control text-error hover:bg-error/10`;
const ACTION_SECONDARY = `${ACTION} bg-control hover:bg-control-hover text-text`;

/**
 * The ids of the installed Console plugins that have settings (their sections of the `console-plugins` config
 * provider); null when the settings could not be read (every card links then: the Config page says what it finds).
 */
async function pluginSettingSections(): Promise<ReadonlySet<string> | null> {
  try {
    const provider = (await getConfig()).find(p => isConsolePluginsProvider(p.id));
    return new Set(provider?.sections.map(s => s.id) ?? []);
  } catch {
    return null;
  }
}

/** The marketplace's plugins installed on this server, above the server's own plugins; nothing when there are none. */
function MarketplaceInstalledSection({ installed }: { installed: AsyncResult<MarketplaceInstalledPlugin[]> }) {
  const { t } = useI18n();
  const canInstall = canInstallConsolePlugins(useExtensions().hasPermission);
  const { run, busy, status } = useMarketplaceActions(installed.refresh);
  const hasPlugins = !!installed.data?.length;
  const sectionsFetcher = useCallback(
    () => (hasPlugins ? pluginSettingSections() : Promise.resolve(new Set<string>())),
    // Read again whenever the installed list is (a plugin installed or updated gets or changes its section)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasPlugins, installed.data],
  );
  const sections = useApi(sectionsFetcher, [sectionsFetcher]);
  if (!hasPlugins && !busy) return <>{status}</>;
  return (
    <section className="space-y-3">
      <SectionTitle title={t('marketplace.installedTitle')} hint={t('marketplace.installedHint')} />
      {status}
      <PagedList rows={installed.data ?? []} prefix="console">
        {rows => (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {rows.map(plugin => (
              <MarketplaceInstalledCard
                key={plugin.name}
                plugin={plugin}
                hasSettings={hasPluginSettings(plugin, sections.data)}
                canInstall={canInstall}
                busy={busy?.name === plugin.name ? busy.action : null}
                working={busy !== null}
                onAction={action => void run(action, { name: plugin.name, title: plugin.title })}
              />
            ))}
          </div>
        )}
      </PagedList>
    </section>
  );
}

const STATUS: Record<InstalledServerPluginStatus, { key: MessageKey; variant: 'success' | 'warning' | 'error' | 'neutral' | 'info' }> = {
  loaded: { key: 'serverMarketplace.statusLoaded', variant: 'success' },
  pending: { key: 'serverMarketplace.statusPending', variant: 'warning' },
  failed: { key: 'serverMarketplace.statusFailed', variant: 'error' },
  skipped: { key: 'serverMarketplace.statusSkipped', variant: 'neutral' },
  removed: { key: 'serverMarketplace.statusRemoved', variant: 'neutral' },
  'needs-configuration': { key: 'serverMarketplace.statusNeedsConfiguration', variant: 'warning' },
  'needs-dependencies': { key: 'dependencies.statusNeedsDependencies', variant: 'warning' },
};

/**
 * A server plugin installed from the marketplace: a Marketplace badge, how it runs (loaded, pending a restart, failed
 * with the error of its last start, skipped, removed, needs configuration with Configure), Update and Remove.
 */
function ServerPluginInstalledCard({ plugin, canInstall, busy, working, onAction, onSetup, onChanged }: {
  plugin: InstalledServerPlugin;
  onChanged: () => void;
  /** Opens the setup wizard (Continue setup). */
  onSetup: () => void;
  canInstall: boolean;
  busy: 'install' | 'update' | 'remove' | null;
  working: boolean;
  onAction: (action: 'update' | 'remove') => void;
}) {
  const { t } = useI18n();
  const title = plugin.title || plugin.name;
  const status = STATUS[plugin.status];
  const removed = plugin.status === 'removed';
  // Setup the person left unfinished: a badge, and Continue setup for whoever may install plugins
  const setupPending = setupUnfinished(plugin) && !removed;
  const canSetup = setupPending && canInstall;
  return (
    <article aria-label={title} className="bg-surface border border-border rounded-xl p-4 flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <ModuleIconView icon={plugin.icon} names={[plugin.package, plugin.name]} />
        <div className="flex-1 min-w-0">
          <div className={TITLE_ROW}>
            {plugin.status === 'loaded' || plugin.status === 'needs-dependencies'
              ? <Link to={pluginPath(plugin.package)} className="font-semibold text-heading text-sm truncate min-w-0 hover:underline">{title}</Link>
              : <span className="font-semibold text-heading text-sm truncate min-w-0">{title}</span>}
            {plugin.version && (
              <span className={VERSION_CHIP}>v{plugin.version}</span>
            )}
          </div>
          <div className="text-[11px] text-subtle font-mono mt-0.5 truncate" title={plugin.package}>{plugin.package}</div>
          {plugin.loadedVersion && plugin.loadedVersion !== plugin.version && (
            <div className="text-[11px] text-subtle mt-0.5">{t('serverMarketplace.runningVersion', { version: plugin.loadedVersion })}</div>
          )}
          {plugin.installedBy && <div className="text-[11px] text-subtle mt-0.5">{t('marketplace.installedBy', { user: plugin.installedBy })}</div>}
          <DependencySummary plugin={plugin} />
          <div className="mt-1.5"><CapabilityChips ids={plugin.capabilities} /></div>
        </div>
      </div>
      <div className={BADGE_ROW}>
        <Badge variant="info">{t('marketplace.badge')}</Badge>
        <span data-testid="load-status"><Badge variant={status.variant} dot>{t(status.key)}</Badge></span>
        {plugin.updateAvailable && !removed && <Badge variant="warning">{t('marketplace.updateAvailable')}</Badge>}
        {setupPending && <span data-testid="setup-unfinished"><Badge variant="warning">{t('plugins.setupBadge')}</Badge></span>}
      </div>
      {plugin.error && (plugin.status === 'failed' || plugin.status === 'skipped') && (
        <div role="alert" className="rounded-lg border border-error/30 bg-error/[0.06] px-3 py-2 text-xs">
          <div className="font-medium text-error">{t('serverMarketplace.loadError')}</div>
          <pre className="mt-0.5 whitespace-pre-wrap break-words font-mono text-[11px] text-text">{plugin.error}</pre>
        </div>
      )}
      {plugin.status === 'needs-configuration' && (
        <>
          <p className="text-xs text-warning">{t('serverMarketplace.needsConfigurationHint')}</p>
          {plugin.missing && plugin.missing.length > 0 && (
            <p className="text-[11px] text-muted font-mono break-all">{t('serverMarketplace.missingSettings', { keys: plugin.missing.join(', ') })}</p>
          )}
        </>
      )}
      {plugin.status === 'needs-dependencies' && (
        <NeedsDependencies title={title} dependencies={plugin.dependencies} onChanged={onChanged} badge={false} />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {plugin.status === 'needs-configuration' && !canSetup && (
          <Link to={serverPluginSettingsPath(plugin)} className={ACTION_PRIMARY} aria-label={t('serverMarketplace.configureOf', { title })}>
            {t('serverMarketplace.configure')}
          </Link>
        )}
        {canSetup && (
          <button type="button" onClick={onSetup} disabled={working} className={ACTION_PRIMARY} aria-label={t('plugins.setupContinueOf', { title })}>
            {t('plugins.setupContinue')}
          </button>
        )}
        {canInstall && plugin.updateAvailable && !removed && (
          <ActionButton label={t('marketplace.update')} className={ACTION_PRIMARY} busy={busy === 'update'} disabled={working}
            onClick={() => onAction('update')} />
        )}
        {canInstall && !removed && (
          <ActionButton label={t('marketplace.remove')} className={ACTION_DANGER} busy={busy === 'remove'} disabled={working}
            onClick={() => onAction('remove')} />
        )}
      </div>
    </article>
  );
}

/** The server plugins installed from the marketplace; nothing when there are none. */
function ServerPluginsInstalledSection({ installed }: { installed: AsyncResult<InstalledServerPlugin[]> }) {
  const { t } = useI18n();
  const canInstall = useExtensions().hasPermission(PLUGINS_INSTALL_PERMISSION);
  const { run, busy, status, openSetup } = useServerPluginActions(installed.refresh);
  if (installed.error) return <ErrorState title={t('serverMarketplace.loadFailed')} error={installed.error} onRetry={installed.refetch} compact />;
  if (!installed.data?.length && !busy) return <>{status}</>;
  return (
    <section className="space-y-3">
      <SectionTitle title={t('serverMarketplace.installedTitle')} hint={t('serverMarketplace.installedHint')} />
      {status}
      <PagedList rows={installed.data ?? []} prefix="store">
        {rows => (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {rows.map(plugin => (
              <ServerPluginInstalledCard
                key={plugin.name}
                plugin={plugin}
                canInstall={canInstall}
                busy={busy?.name === plugin.name ? busy.action : null}
                working={busy !== null}
                onAction={action => void run(action, { name: plugin.name, title: plugin.title, package: plugin.package, version: plugin.version, installedCapabilities: plugin.capabilities })}
                onSetup={() => openSetup({ name: plugin.name, title: plugin.title })}
                onChanged={installed.refresh}
              />
            ))}
          </div>
        )}
      </PagedList>
    </section>
  );
}

function SectionTitle({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="mb-3">
      <h3 className="text-sm font-semibold text-heading">{title}</h3>
      <p className="text-xs text-subtle">{hint}</p>
    </div>
  );
}

/** The Installed tab: marketplace plugins, the server's packages, its command modules. */
function InstalledTab({ modules, installed, round }: {
  modules: AsyncResult<PluginInfo[]>;
  installed: AsyncResult<InstalledPluginDto[] | null>;
  round: number;
}) {
  const { data, loading, error, refetch: refetchModules, refresh: refreshModules } = modules;
  const marketplace = useApi(getMarketplaceInstalled, [round]);
  useExtensionsChanged(marketplace.refresh);
  const serverPlugins = useApi(getInstalledServerPlugins, [round]);
  useServerPluginsChanged(serverPlugins.refresh);
  // A plugin that starts or stops waiting for its dependencies (after a restart): its card's state changes
  useDependencyNotifications(serverPlugins.refresh);
  useDependencyNotifications(installed.refresh);
  // A marketplace server plugin is listed once, in its own section with how it runs
  const fromMarketplace = new Set((serverPlugins.data ?? []).map(p => p.package));
  const hostPackages = installed.data?.filter(p => p.source !== 'marketplace' && !fromMarketplace.has(p.id)) ?? null;
  const { t } = useI18n();

  // A toggle that fails says so (the card keeps its state); the list is reloaded quietly either way
  const [toggleError, setToggleError] = useState<string | null>(null);
  async function handleToggle(id: string) {
    setToggleError(null);
    try {
      await togglePlugin(id);
    } catch (err) {
      const name = data?.find(p => p.id === id)?.name || id;
      setToggleError(t('plugins.toggleFailed', { name, message: serverMessage(err) }));
    }
    refreshModules();
  }

  return (
    <div className="space-y-8">
      <MarketplaceInstalledSection installed={marketplace} />
      <ServerPluginsInstalledSection installed={serverPlugins} />
      {installed.loading && !installed.data && <PluginCardsSkeleton count={3} />}
      {hostPackages && hostPackages.length > 0 && (
        <section>
          <SectionTitle title={t('plugins.serverPlugins')} hint={t('plugins.serverPluginsHint')} />
          <PagedList rows={hostPackages} prefix="pkg">
            {rows => (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {rows.map(plugin => <InstalledPluginCard key={plugin.id} plugin={plugin} onChanged={installed.refresh} />)}
              </div>
            )}
          </PagedList>
        </section>
      )}

      <section>
        {installed.data && installed.data.length > 0 && (
          <SectionTitle title={t('plugins.commandModules')} hint={t('plugins.commandModulesHint')} />
        )}
        {loading && !data && <PluginCardsSkeleton count={6} label={t('plugins.loadingPlugins')} />}
        {error && <ErrorState error={error} onRetry={refetchModules} />}
        {toggleError && <ErrorState error={toggleError} title={t('plugins.manager')} compact className="mb-4" />}

        {!error && data && (
          <PagedList rows={data} prefix="mod">
            {rows => (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {rows.map((plugin: PluginInfo) => (
                  <PluginCard key={plugin.id} plugin={plugin} onToggle={handleToggle} />
                ))}
                {data.length === 0 && (
                  <EmptyState
                    className="col-span-full bg-surface border border-border rounded-xl"
                    message={installed.data && installed.data.length > 0 ? t('plugins.noModules') : t('plugins.noPlugins')}
                  />
                )}
              </div>
            )}
          </PagedList>
        )}
      </section>
    </div>
  );
}

const TABS: ReadonlyArray<{ id: PluginsTab; label: MessageKey }> = [
  { id: 'installed', label: 'marketplace.tabInstalled' },
  { id: 'marketplace', label: 'marketplace.tabMarketplace' },
  { id: 'updates', label: 'updates.tab' },
  { id: 'dependencies', label: 'dependencies.tab' },
];

/**
 * Plugins: the Installed, Marketplace, Updates and Dependencies tabs, the tab kept in the URL (`?tab=marketplace`,
 * `?tab=updates`, `?tab=dependencies`).
 */
export default function PluginsPage() {
  const { t } = useI18n();
  // Refresh reloads the open tab
  const [round, setRound] = useState(0);
  const modules = useApi(getPlugins, [round]);
  const installed = useApi(getInstalledPlugins, [round]);
  const [params, setParams] = useSearchParams();
  const tab = pluginsTab(params);
  const location = useLocation();
  const removedPage = (location.state as PluginsPageState | null)?.removedPage;
  const [dismissed, setDismissed] = useState<string | null>(null);
  // The Updates tab's result, loaded with the page: its count is the tab's badge
  const updates = useApi(getUpdates, [round]);
  const updateCount = updates.data?.count ?? 0;
  // A new check's update notifications (or one resolved after an update) refresh the badge
  const subscribe = useOptionalWebSocket()?.subscribe;
  const refreshUpdates = updates.refresh;
  useEffect(() => subscribe?.(NOTIFICATION_CHANGED_EVENT, event => {
    if (typeof event.data.key === 'string' && event.data.key.startsWith('update:')) refreshUpdates();
  }), [subscribe, refreshUpdates]);

  const selectTab = useCallback((next: PluginsTab) => setParams(prev => {
    const query = new URLSearchParams(prev);
    // Each tab's lists start on their first page
    for (const key of [...query.keys()]) if (/^(console|store|pkg|mod|upd|code|dep)(page|size)$/.test(key)) query.delete(key);
    if (next === 'installed') {
      query.delete('tab');
      query.delete('kind');
    } else {
      query.set('tab', next);
      if (next !== 'marketplace') query.delete('kind');
    }
    return query;
  }, { replace: true }), [setParams]);

  // Arrow keys move between the tabs (the tablist pattern)
  function onTabKey(e: React.KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = e.key === 'ArrowRight' ? 1 : TABS.length - 1;
    const next = TABS[(TABS.findIndex(x => x.id === tab) + step) % TABS.length].id;
    selectTab(next);
    document.getElementById(`plugins-tab-${next}`)?.focus();
  }

  return (
    <div>
      <PageHeader
        title={t('nav.plugins')}
        subtitle={installed.data ? t('plugins.subtitle', { count: installed.data.length })
          : modules.data ? t('plugins.subtitle', { count: modules.data.length }) : t('plugins.manager')}
        actions={
          <button
            onClick={() => setRound(n => n + 1)}
            className="px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors"
          >
            {t('common.refresh')}
          </button>
        }
      />
      <div className="p-4 sm:p-6 space-y-6">
        {removedPage && dismissed !== removedPage && (
          <Notice message={t('marketplace.pageRemoved', { title: removedPage })} onDismiss={() => setDismissed(removedPage)} />
        )}
        <div role="tablist" aria-label={t('marketplace.tabs')} className="flex gap-1 border-b border-border overflow-x-auto overscroll-x-contain" onKeyDown={onTabKey}>
          {TABS.map(item => (
            <button
              key={item.id}
              id={`plugins-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              aria-controls={`plugins-panel-${item.id}`}
              tabIndex={tab === item.id ? 0 : -1}
              onClick={() => selectTab(item.id)}
              className={`-mb-px shrink-0 whitespace-nowrap inline-flex items-center px-3 py-2 text-sm border-b-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                tab === item.id ? 'border-primary text-heading font-medium' : 'border-transparent text-muted hover:text-text'
              }`}
            >
              {t(item.label)}
              {item.id === 'updates' && updateCount > 0 && (
                <span
                  data-testid="updates-tab-badge"
                  aria-label={t('updates.tabCount', { count: updateCount })}
                  className="ml-1.5 inline-flex min-w-[1.25rem] h-5 px-1.5 items-center justify-center rounded-full bg-warning/15 text-warning text-[11px] font-semibold"
                >
                  {updateCount}
                </span>
              )}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={`plugins-panel-${tab}`} aria-labelledby={`plugins-tab-${tab}`}>
          {tab === 'installed' && <InstalledTab modules={modules} installed={installed} round={round} />}
          {tab === 'marketplace' && <MarketplaceTab key={round} refreshed={round > 0} />}
          {tab === 'updates' && <UpdatesTab updates={updates} />}
          {tab === 'dependencies' && <DependencyGraphTab round={round} packages={installed.data} />}
        </div>
      </div>
    </div>
  );
}
