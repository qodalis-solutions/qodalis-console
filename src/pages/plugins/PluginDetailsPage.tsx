import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useConsolePageContext } from '../../hooks/useConsolePageContext';
import type { ConsoleExtensionInfo } from '@qodalis/console-kit';
import {
  ChipList, DataTable, EmptyState, ErrorState, Pagination, SkeletonPage, SkeletonTable, SkeletonText,
} from '@qodalis/console-kit';
import PageHeader from '../../components/PageHeader';
import Badge from '../../components/Badge';
import { useApi } from '../../hooks/useApi';
import { getInstalledPlugins, getPlugins, togglePlugin } from '../../api/plugins';
import { getAllCommands } from '../../api/commands';
import { getInstalledServerPlugins, PLUGINS_INSTALL_PERMISSION, setupUnfinished } from '../../api/serverMarketplace';
import PluginSetupWizard from './setup/PluginSetupWizard';
import { useClampSearchPage, useSearchPaging } from '../../hooks/useSearchPaging';
import { ConfigConflictError, getConfig, getConfigProvider, updateConfigSection } from '../../api/config';
import { ApiError } from '../../api/client';
import { useOptionalWebSocket } from '../../context/WebSocketContext';
import { serverMessage } from '../../api/auth';
import { useExtensions } from '../../context/ExtensionsContext';
import { useLeaveGuard } from '../../hooks/useLeaveGuard';
import ConfigEditor from '../config/ConfigEditor';
import { extensionTitle } from '../../components/navItems';
import type { CommandDescriptor, ConfigProvider, InstalledPluginDto, PluginInfo } from '../../types';
import { useI18n } from '../../i18n';
import ModuleIconView from './ModuleIconView';
import PluginToggle from './PluginToggle';
import { pluginPath } from './pluginPath';
import { hasDeclarations } from '../../api/pluginDependencies';
import { DependenciesSection, NeedsDependencies, RequiredBySection } from './DependencyParts';
import {
  commandPermissions, moduleCommands, packagePluginKey, pluginKey, providedModules, providingPackage,
} from './pluginMatch';

/** The modules and the installed packages (null on servers that do not list them, or when that list failed). */
async function loadPlugins(): Promise<{ modules: PluginInfo[]; packages: InstalledPluginDto[] | null }> {
  const [modules, packages] = await Promise.all([getPlugins(), getInstalledPlugins().catch(() => null)]);
  return { modules: Array.isArray(modules) ? modules : [], packages };
}

/**
 * The config providers, or none when the user may not read them or the server has none (403, 404). Any other failure
 * rejects, so a failed refetch keeps the providers read before (and the editor embedded below them).
 */
async function loadConfig(): Promise<ConfigProvider[]> {
  try {
    return await getConfig();
  } catch (err) {
    if (err instanceof ApiError && (err.status === 403 || err.status === 404)) return [];
    throw err;
  }
}

/** The hidden pages and the version of the Console's `navigation` section. */
function navigationState(provider: ConfigProvider | undefined): { exists: boolean; hidden: string[]; version?: string | null } {
  const section = provider?.sections.find(s => s.id === NAVIGATION_SECTION);
  const value = section?.entries.find(e => e.key === 'hiddenPages')?.value;
  return {
    exists: !!section,
    hidden: Array.isArray(value) ? (value as unknown[]).filter((v): v is string => typeof v === 'string') : [],
    version: section?.version,
  };
}

/** The text of a link to the Commands page filtered to one command. */
const commandsLink = (command: string) => `/commands?q=${encodeURIComponent(command)}`;

function Section({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-heading">{title}</h3>
          {hint && <p className="text-xs text-subtle">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Breadcrumb({ current }: { current: string }) {
  const { t } = useI18n();
  return (
    <nav aria-label={t('plugins.breadcrumb')} className="text-xs text-subtle">
      <ol className="flex items-center gap-1.5 min-w-0">
        <li>
          <Link to="/plugins" className="text-accent hover:underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            {t('nav.plugins')}
          </Link>
        </li>
        <li aria-hidden>/</li>
        <li aria-current="page" className="truncate text-muted">{current}</li>
      </ol>
    </nav>
  );
}

/** Sub-commands or permissions in a cell: three, the others behind +N more in a dialog titled `title`. */
function Chips({ items, title, label }: { items: string[]; title: string; label: string }) {
  return (
    <ChipList
      items={items}
      max={3}
      title={title}
      label={label}
      chipClassName="font-mono text-[11px] text-muted bg-control border border-border px-1.5 py-0.5 rounded"
    />
  );
}

/** The card at the top: icon, name, version, author or package id, description, state and the switch. */
function HeaderCard({ icon, names, name, version, byline, description, status, action }: {
  icon?: string | null;
  names: string[];
  name: string;
  version?: string | null;
  byline?: ReactNode;
  description?: string | null;
  status?: ReactNode;
  action?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="bg-surface border border-border rounded-xl p-4 sm:p-5 flex items-start gap-4">
      <ModuleIconView icon={icon} names={names} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="font-semibold text-heading text-base truncate">{name}</h2>
          {version && <span className="text-[10px] text-subtle font-mono bg-control px-1.5 py-0.5 rounded">v{version}</span>}
          {status}
        </div>
        {byline && <div className="text-xs text-subtle mt-0.5">{byline}</div>}
        <p className="text-sm text-muted mt-2">{description || t('plugins.noDescription')}</p>
      </div>
      {action && <div className="shrink-0 pt-1">{action}</div>}
    </div>
  );
}

function CommandsTable({ commands, paging }: { commands: CommandDescriptor[]; paging: ReturnType<typeof useSearchPaging> }) {
  const { t } = useI18n();
  const permissions = new Map(commands.map(c => [c.command, commandPermissions(c)]));
  const anyPermissions = [...permissions.values()].some(p => p.length > 0);
  return (
    <DataTable<CommandDescriptor>
      keyExtractor={c => c.command}
      data={commands}
      page={{ index: paging.page, size: paging.pageSize }}
      defaultSort={{ key: 'command', direction: 'asc' }}
      columns={[
        {
          key: 'command',
          header: t('commands.colCommand'),
          sortValue: c => c.command,
          render: c => (
            <Link
              to={commandsLink(c.command)}
              title={t('plugins.openInCommands', { command: c.command })}
              className="font-mono text-sm text-accent hover:underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {c.icon && <span aria-hidden className="mr-1.5">{c.icon}</span>}
              {c.command}
            </Link>
          ),
        },
        { key: 'description', header: t('commands.colDescription'), render: c => <span className="text-muted">{c.description || '—'}</span> },
        { key: 'sub', header: t('commands.subCommands'), render: c => (
          <Chips items={(c.processors ?? []).map(s => s.command)} label={t('commands.subCommands')} title={t('commands.subCommandsOf', { command: c.command })} />
        ) },
        ...(anyPermissions
          ? [{ key: 'permissions', header: t('plugins.colPermissions'), render: (c: CommandDescriptor) => (
            <Chips items={permissions.get(c.command) ?? []} label={t('plugins.colPermissions')} title={t('commands.permissionsOf', { command: c.command })} />
          ) }]
          : []),
      ]}
    />
  );
}

/** The Console's own config provider and section: `hiddenPages` lists the pages left out of the menu. */
const CONSOLE_PROVIDER = 'console';
const NAVIGATION_SECTION = 'navigation';

/**
 * The plugin's Console pages. With `menu` (the server has the `console` config provider), each page has a "Show in the
 * left menu" switch; `canChange` is whether the user holds `config:write`.
 */
function PagesList({ pages, menu }: {
  pages: ConsoleExtensionInfo[];
  menu?: { canChange: boolean; saving: boolean; onChange: (page: ConsoleExtensionInfo, show: boolean) => Promise<void> };
}) {
  const { t, locale } = useI18n();
  return (
    <Section title={t('plugins.pagesTitle')} hint={t('plugins.pagesHint')}>
      <ul className={menu ? 'space-y-2' : 'flex flex-wrap gap-2'}>
        {pages.map(page => (
          <li key={page.id} className={menu ? 'flex flex-wrap items-center justify-between gap-3 bg-surface border border-border rounded-lg px-3 py-2' : undefined}>
            <Link
              to={`/x/${page.id}`}
              className={`inline-flex items-center gap-2 text-sm text-text focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                menu ? 'rounded hover:underline' : 'px-3 py-2 bg-surface border border-border rounded-lg hover:border-primary/50'
              }`}
            >
              {page.icon && <span aria-hidden>{page.icon}</span>}
              {extensionTitle(page, locale)}
            </Link>
            {menu && (
              <span className="inline-flex items-center gap-2 text-xs text-muted">
                {t('plugins.showInMenu')}
                <PluginToggle
                  enabled={page.menu !== false}
                  label={`${t('plugins.showInMenu')}: ${extensionTitle(page, locale)}`}
                  disabled={!menu.canChange || menu.saving}
                  title={menu.canChange ? undefined : t('plugins.menuNeedsWrite')}
                  onToggle={() => menu.onChange(page, page.menu === false)}
                />
              </span>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** A small card linking to another details page (the package of a module, the modules of a package). */
function PluginLinkCard({ id, icon, name, version, detail, status }: {
  id: string; icon?: string | null; name: string; version?: string | null; detail?: string; status?: ReactNode;
}) {
  return (
    <Link
      to={pluginPath(id)}
      className="flex items-start gap-3 bg-surface border border-border rounded-xl p-3 hover:border-primary/50 hover:bg-control transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <ModuleIconView icon={icon} names={[id, name]} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-semibold text-heading text-sm truncate">{name}</span>
          {version && <span className="text-[10px] text-subtle font-mono bg-control px-1.5 py-0.5 rounded">v{version}</span>}
          {status}
        </div>
        {detail && <div className="text-[11px] text-subtle font-mono mt-0.5 truncate" title={detail}>{detail}</div>}
      </div>
    </Link>
  );
}

function EnabledBadge({ enabled }: { enabled: boolean }) {
  const { t } = useI18n();
  return <Badge variant={enabled ? 'success' : 'neutral'} dot>{enabled ? t('common.enabled') : t('common.disabled')}</Badge>;
}

/**
 * One plugin: a command module (`GET /api/v1/qd/plugins`) with its commands, Console pages, configuration and
 * the package that provides it, or an installed package (`/plugins/installed`) with the modules it provides.
 */
export default function PluginDetailsPage() {
  const id = useParams().id ?? '';
  const { t, locale } = useI18n();
  const plugins = useApi(loadPlugins, []);
  // The module's commands are picked from every command (the server cannot filter by module): all pages, then a pager here
  const commands = useApi(() => getAllCommands(), []);
  const commandPaging = useSearchPaging({ prefix: 'cmd' });
  const config = useApi(loadConfig, []);
  const { extensions, hasPermission, reload: reloadExtensions } = useExtensions();
  const [dirty, setDirty] = useState(false);
  const leaveDialog = useLeaveGuard(dirty);
  const [menuNotice, setMenuNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);

  // A plugin installed from the Plugin store that has setup left to do (the wizard reopens from here)
  const canInstall = hasPermission(PLUGINS_INSTALL_PERMISSION);
  const storePlugins = useApi(() => (canInstall ? getInstalledServerPlugins().catch(() => []) : Promise.resolve([])), [canInstall]);
  const [setupOpen, setSetupOpen] = useState(false);

  const module = plugins.data?.modules.find(m => m.id === id);
  const ownCommands = module && commands.data ? moduleCommands(commands.data, module) : undefined;
  useClampSearchPage(commandPaging, ownCommands?.length);
  const pkg = module ? undefined : plugins.data?.packages?.find(p => p.id === id);
  // Whose dependencies the page shows: the package, or, opened by module id, the package that declares it (its
  // `pluginId`, else the one providing the module)
  const deps = pkg ?? (module
    ? plugins.data?.packages?.find(p => p.pluginId === module.id) ?? providingPackage(plugins.data?.packages, module.id)
    : undefined);
  const setupPlugin = (storePlugins.data ?? []).find(p =>
    setupUnfinished(p) && [id, pkg?.id, module?.id].some(known => known !== undefined && (p.package === known || p.name === known)));
  const shown = module ?? pkg;
  useConsolePageContext(shown && {
    plugin: 'plugins',
    kind: 'plugin',
    id: shown.id,
    title: shown.name,
    data: { kind: module ? 'module' : 'package', version: shown.version, ...(module ? { enabled: module.enabled } : {}) },
  });
  // The words a page or a config provider of this plugin is named with: the module's id, or the package's plugin
  const key = module ? pluginKey(module.id) : pkg ? packagePluginKey(pkg.id) : null;
  const pages = key ? extensions.filter(e => pluginKey(e.id) === key) : [];
  // Its settings: the providers named like it, and the one a package declares (`settings`, a plugin added in code)
  const providers = key ? (config.data ?? []).filter(p => pluginKey(p.id) === key || (!!pkg?.settings && p.id === pkg.settings)) : [];

  // The menu switch: only on a server with the `console` config provider (older servers have no switch)
  const navigation = navigationState((config.data ?? []).find(p => p.id === CONSOLE_PROVIDER));
  const [savingMenu, setSavingMenu] = useState(false);

  // The switches follow the Console section when someone else (or another tab) changes it
  const subscribe = useOptionalWebSocket()?.subscribe;
  const refreshConfig = config.refresh;
  useEffect(
    () => subscribe?.('config:changed', event => { if (event.data.provider === CONSOLE_PROVIDER) refreshConfig(); }),
    [subscribe, refreshConfig],
  );

  async function changeMenu(page: ConsoleExtensionInfo, show: boolean) {
    if (savingMenu) return;
    setSavingMenu(true);
    setMenuNotice(null);
    const next = (hidden: string[]) => (show ? hidden.filter(id => id !== page.id) : [...new Set([...hidden, page.id])]);
    try {
      try {
        await updateConfigSection(CONSOLE_PROVIDER, NAVIGATION_SECTION, { hiddenPages: next(navigation.hidden) }, navigation.version);
      } catch (err) {
        if (!(err instanceof ConfigConflictError)) throw err;
        // The list changed since it was read: once more, from the current list and version
        const fresh = navigationState(await getConfigProvider(CONSOLE_PROVIDER));
        await updateConfigSection(CONSOLE_PROVIDER, NAVIGATION_SECTION, { hiddenPages: next(fresh.hidden) }, fresh.version);
      }
      setMenuNotice({ kind: 'ok', text: t(show ? 'plugins.menuShown' : 'plugins.menuHidden', { page: extensionTitle(page, locale) }) });
    } catch (err) {
      const message = err instanceof ConfigConflictError ? t('config.conflict') : serverMessage(err);
      setMenuNotice({ kind: 'error', text: t('plugins.menuFailed', { message }) });
    } finally {
      setSavingMenu(false);
    }
    // The switch follows the server either way (a conflict shows the newer list)
    reloadExtensions();
    config.refresh();
  }

  function refetch() {
    plugins.refetch();
    commands.refetch();
    config.refetch();
  }

  async function handleToggle(target: PluginInfo) {
    setToggleError(null);
    try {
      await togglePlugin(target.id);
    } catch (err) {
      setToggleError(t('plugins.toggleFailed', { name: target.name || target.id, message: serverMessage(err) }));
    }
    plugins.refresh();
  }

  if (plugins.loading && !plugins.data) return <SkeletonPage label={t('plugins.loadingDetails')} />;

  const title = module ? module.name || module.id : pkg ? pkg.name || pkg.id : id;
  const header = (
    <PageHeader
      title={t('nav.plugins')}
      subtitle={module ? t('plugins.moduleKind') : pkg ? t('plugins.packageKind') : undefined}
      actions={
        <button
          onClick={refetch}
          className="px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors"
        >
          {t('common.refresh')}
        </button>
      }
    />
  );

  if (plugins.error && !plugins.data) {
    return (
      <div>
        {header}
        <div className="p-4 sm:p-6 space-y-4">
          <Breadcrumb current={id} />
          <ErrorState error={plugins.error} onRetry={plugins.refetch} />
        </div>
      </div>
    );
  }

  if (!module && !pkg) {
    return (
      <div>
        {header}
        <div className="p-4 sm:p-6 space-y-4">
          <Breadcrumb current={id} />
          <EmptyState
            className="bg-surface border border-border rounded-xl"
            message={t('plugins.notFound')}
            detail={t('plugins.notFoundDetail', { id })}
            action={<Link to="/plugins" className="text-sm text-accent hover:underline">{t('plugins.backToPlugins')}</Link>}
          />
        </div>
      </div>
    );
  }

  return (
    <div>
      {header}
      {leaveDialog}
      <div className="p-4 sm:p-6 space-y-8">
        <div className="space-y-3">
          <Breadcrumb current={title} />
          {module ? (
            <HeaderCard
              icon={module.icon}
              names={[module.id, module.name]}
              name={title}
              version={module.version}
              byline={module.author ? t('plugins.byAuthor', { author: module.author }) : undefined}
              description={module.description}
              status={<EnabledBadge enabled={module.enabled} />}
              action={<PluginToggle enabled={module.enabled} onToggle={() => handleToggle(module)} />}
            />
          ) : pkg && (
            <HeaderCard
              icon={pkg.icon}
              names={[pkg.id, pkg.name]}
              name={title}
              version={pkg.version}
              byline={<span className="font-mono">{pkg.id}</span>}
              description={pkg.description}
              status={pkg.status === 'needs-dependencies'
                ? <Badge variant="warning" dot>{t('dependencies.statusNeedsDependencies')}</Badge>
                : undefined}
            />
          )}
          {setupPlugin && (
            <div data-testid="setup-unfinished" className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/30 bg-warning/[0.06] px-4 py-3">
              <Badge variant="warning">{t('plugins.setupBadge')}</Badge>
              <button type="button" onClick={() => setSetupOpen(true)} aria-label={t('plugins.setupContinueOf', { title })}
                className="px-3 py-1.5 text-xs rounded-lg bg-primary hover:bg-primary-hover text-on-primary">
                {t('plugins.setupContinue')}
              </button>
            </div>
          )}
          {setupOpen && setupPlugin && (
            <PluginSetupWizard name={setupPlugin.name} title={setupPlugin.title} onClose={() => { setSetupOpen(false); storePlugins.refresh(); }} />
          )}
          {pkg?.status === 'needs-dependencies' && (
            <NeedsDependencies title={title} dependencies={pkg.dependencies} onChanged={plugins.refresh} badge={false}
              className="rounded-xl border border-warning/30 bg-warning/[0.06] px-4 py-3" />
          )}
          {toggleError && <ErrorState error={toggleError} title={t('plugins.manager')} compact />}
          {/* A failed refresh keeps what was loaded; the failure is said above it */}
          {plugins.error && <ErrorState error={plugins.error} onRetry={plugins.refetch} compact />}
          {config.error && <ErrorState error={config.error} onRetry={config.refetch} compact />}
        </div>

        {module && (
          <Section title={t('plugins.commandsTitle')} hint={t('plugins.commandsHint')}>
            {commands.loading && !commands.data && <SkeletonTable rows={3} columns={3} label={t('commands.loadingCommands')} />}
            {commands.error && <ErrorState error={commands.error} onRetry={commands.refetch} compact />}
            {commands.data && !commands.error && (() => {
              const own = ownCommands ?? [];
              return own.length > 0
                ? (
                  <>
                    <CommandsTable commands={own} paging={commandPaging} />
                    <Pagination page={commandPaging.page} pageSize={commandPaging.pageSize} total={own.length} onPage={commandPaging.setPage} onPageSize={commandPaging.setPageSize} sizes={commandPaging.sizes} />
                  </>
                )
                : <EmptyState className="bg-surface border border-border rounded-xl" message={t('plugins.noModuleCommands')} />;
            })()}
          </Section>
        )}

        {pkg && plugins.data && (() => {
          const provided = providedModules(plugins.data.modules, pkg.id);
          return provided.length > 0 && (
            <Section title={t('plugins.commandModules')} hint={t('plugins.providedModulesHint')}>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {provided.map(m => (
                  <PluginLinkCard key={m.id} id={m.id} icon={m.icon} name={m.name || m.id} version={m.version}
                    detail={t('plugins.processorCount', { count: m.processorCount ?? m.processors?.length ?? 0 })}
                    status={<EnabledBadge enabled={m.enabled} />} />
                ))}
              </div>
            </Section>
          );
        })()}

        {/* Servers with dependencies send the fields (empty when it declares none); older ones send none of them */}
        {deps && (deps.dependencies !== undefined || hasDeclarations(deps)) && <DependenciesSection plugin={deps} packages={plugins.data?.packages} />}
        {deps?.dependents !== undefined && <RequiredBySection dependents={deps.dependents} packages={plugins.data?.packages} />}

        {pages.length > 0 && (
          <PagesList pages={pages} menu={navigation.exists ? { canChange: hasPermission('config:write'), saving: savingMenu, onChange: changeMenu } : undefined} />
        )}
        {menuNotice && (
          <p role={menuNotice.kind === 'error' ? 'alert' : 'status'} className={`text-xs ${menuNotice.kind === 'error' ? 'text-error' : 'text-success'}`}>{menuNotice.text}</p>
        )}

        {config.loading && !config.data && <SkeletonText lines={2} label={t('plugins.loadingDetails')} />}
        {providers.length > 0 && (
          <Section
            title={t('plugins.configTitle')}
            hint={t('plugins.configHint')}
            action={
              <Link
                to={`/system/config?provider=${encodeURIComponent(providers[0].id)}`}
                className="shrink-0 text-xs text-accent hover:underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {t('plugins.openInConfig')}
              </Link>
            }
          >
            <ConfigEditor key={id} layout="embedded" providers={providers.map(p => p.id)} onDirtyChange={setDirty} />
          </Section>
        )}
        {/* Said, not left out, once the settings could be read (none at all: not allowed, or a server without them) */}
        {providers.length === 0 && !!config.data?.length && (
          <Section title={t('plugins.configTitle')}>
            <p data-testid="no-settings" className="text-xs text-subtle">{t('marketplace.noSettings')}</p>
          </Section>
        )}

        {module && (() => {
          const provider = providingPackage(plugins.data?.packages, module.id);
          return provider && (
            <Section title={t('plugins.packageTitle')} hint={t('plugins.packageHint')}>
              <div className="max-w-md">
                <PluginLinkCard id={provider.id} icon={provider.icon} name={provider.name || provider.id}
                  version={provider.version} detail={provider.id} />
              </div>
            </Section>
          );
        })()}
      </div>
    </div>
  );
}
