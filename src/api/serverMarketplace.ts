import { errorText } from '@qodalis/console-kit';
import { apiFetch, ApiError } from './client';
import { configValidationError } from './config';
import { readInstalled as readInstallState, readPluginConfig } from './marketplace';
import { readDeclarations, readDependencyFields } from './pluginDependencies';
import type {
  InstalledServerPlugin,
  InstalledServerPluginStatus,
  PluginSetupSave,
  PluginSetupState,
  PluginSetupStepId,
  PluginSetupView,
  ServerMarketplaceInfo,
  ServerPlatform,
  ServerPluginChangeResult,
  ServerPluginDetails,
  ServerPluginItem,
  ServerPluginOwnPlatform,
  ServerPluginPackage,
  ServerPluginPage,
  ServerPluginPlan,
  ServerPluginPlanAction,
  ServerPluginVersion,
} from '../types';

/** The admin plugin's server marketplace (server plugins installed at runtime, run after a restart). */
export const SERVER_MARKETPLACE_API = '/api/v1/qd/server/marketplace';

/** The permission installing, updating and removing server plugins needs. */
export const PLUGINS_INSTALL_PERMISSION = 'plugins:install';

/** The server event sent when a server plugin is installed, updated or removed. */
export const SERVER_PLUGINS_CHANGED_EVENT = 'server:plugins-changed';

/** Every server platform, in the order the badges show them. */
export const SERVER_PLATFORMS: readonly ServerPlatform[] = ['node', 'python', 'dotnet'];

/** A platform's name as people know it. */
export const PLATFORM_LABELS: Record<ServerPlatform, string> = { node: 'Node', python: 'Python', dotnet: '.NET' };

/** The registry each platform's packages come from. */
const REGISTRY_PLATFORM: Record<string, ServerPlatform> = { npm: 'node', pypi: 'python', nuget: 'dotnet' };

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const optionalText = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
const isPlatform = (value: unknown): value is ServerPlatform => typeof value === 'string' && (SERVER_PLATFORMS as readonly string[]).includes(value);
/** An http(s) URL; anything else from a package's metadata is not linked. */
const httpUrl = (value: unknown): string | undefined => (typeof value === 'string' && /^https?:\/\//i.test(value) ? value : undefined);

/** `npm install …`, `pip install …` or `dotnet add package …` for a platform's package. */
export function installCommand(platform: ServerPlatform, pkg: string): string {
  if (platform === 'python') return `pip install ${pkg}`;
  if (platform === 'dotnet') return `dotnet add package ${pkg}`;
  return `npm install ${pkg}`;
}

/** `{ node: { package, … } }` (the marketplace's map) or `[{ platform, package }]`. */
function readPlatforms(value: unknown): Partial<Record<ServerPlatform, ServerPluginPackage>> {
  const entries: Array<[unknown, unknown]> = Array.isArray(value)
    ? value.filter(isObject).map(p => [p.platform ?? REGISTRY_PLATFORM[text(p.registry)], p])
    : isObject(value) ? Object.entries(value) : [];
  const platforms: Partial<Record<ServerPlatform, ServerPluginPackage>> = {};
  for (const [platform, p] of entries) {
    if (!isPlatform(platform) || !isObject(p) || typeof p.package !== 'string' || !p.package) continue;
    platforms[platform] = {
      package: p.package,
      ...(optionalText(p.registry) ? { registry: p.registry as string } : {}),
      latest: typeof p.latest === 'string' ? p.latest : null,
      ...(optionalText(p.install) ? { install: p.install as string } : {}),
      ...(optionalText(p.readme) ? { readme: p.readme as string } : {}),
      ...(optionalText(p.readmeFormat) ? { readmeFormat: p.readmeFormat as string } : {}),
    };
  }
  return platforms;
}

function readOwnPlatform(value: unknown): ServerPluginOwnPlatform | null {
  if (!isObject(value) || typeof value.package !== 'string') return null;
  return {
    package: value.package,
    latest: typeof value.latest === 'string' ? value.latest : null,
    installed: typeof value.installed === 'string' ? value.installed : null,
    compatible: value.compatible !== false,
    ...(optionalText(value.reason) ? { reason: value.reason as string } : {}),
  };
}

/** A server plugin with the server's annotations; missing fields get safe defaults (not installed, not allowed). */
export function readServerPluginItem(value: Json): ServerPluginItem {
  const publisher = isObject(value.publisher) ? value.publisher : {};
  const name = text(value.name);
  const homepage = httpUrl(value.homepage);
  const repository = httpUrl(isObject(value.repository) ? value.repository.url : value.repository);
  const own = readOwnPlatform(value.platform);
  return {
    name,
    title: text(value.title) || text(value.shortName) || name,
    description: text(value.description),
    ...(optionalText(value.icon) ? { icon: value.icon as string } : {}),
    publisher: { name: text(publisher.name), verified: publisher.verified === true },
    platforms: readPlatforms(value.platforms),
    platform: own,
    otherPlatforms: Array.isArray(value.otherPlatforms) ? value.otherPlatforms.filter((p): p is string => typeof p === 'string') : [],
    autoInstall: value.autoInstall !== false,
    ...(optionalText(value.autoInstallReason) ? { autoInstallReason: value.autoInstallReason as string } : {}),
    installed: readInstallState(value.installed) ?? (own?.installed ? { version: own.installed, source: 'marketplace' } : null),
    updateAvailable: value.updateAvailable === true,
    allowed: value.allowed === true,
    ...(optionalText(value.blockedReason) ? { blockedReason: value.blockedReason as string } : {}),
    ...(homepage ? { homepage } : {}),
    ...(repository ? { repository } : {}),
  };
}

/** What a plugin declares it does (`capabilities`, a list of ids; absent when none): the strings only, the page ignores ids it does not know. */
function readCapabilities(value: Json): { capabilities?: string[] } {
  const ids = Array.isArray(value.capabilities) ? value.capabilities.filter((c): c is string => typeof c === 'string' && c !== '') : [];
  return ids.length > 0 ? { capabilities: ids } : {};
}

function readVersion(value: Json): ServerPluginVersion {
  return {
    version: text(value.version),
    platform: text(value.platform) || REGISTRY_PLATFORM[text(value.registry)] || '',
    ...(optionalText(value.package) ? { package: value.package as string } : {}),
    ...(optionalText(value.status) ? { status: value.status as string } : {}),
    ...(optionalText(value.publishedAt) ? { publishedAt: value.publishedAt as string } : {}),
    ...(optionalText(value.serverRange) ? { serverRange: value.serverRange as string } : {}),
    ...(typeof value.allowed === 'boolean' ? { allowed: value.allowed } : {}),
    ...(optionalText(value.blockedReason) ? { blockedReason: value.blockedReason as string } : {}),
    ...readCapabilities(value),
    ...readDeclarations(value),
  };
}

const compareVersions = (a: string, b: string) => b.localeCompare(a, undefined, { numeric: true });

function readDetails(value: Json): ServerPluginDetails {
  const versions = Array.isArray(value.versions) ? value.versions.filter(isObject).map(readVersion).filter(v => v.version) : [];
  versions.sort((a, b) => compareVersions(a.version, b.version));
  // The plugin's settings, or its newest version's that declares some
  const config = readPluginConfig(value.config)
    ?? (Array.isArray(value.versions) ? value.versions.filter(isObject).map(v => readPluginConfig(v.config)).find(c => c) : undefined);
  return {
    ...readServerPluginItem(value),
    readme: text(value.readme),
    versions,
    ...(config ? { config } : {}),
    ...(optionalText(value.license) ? { license: value.license as string } : {}),
  };
}

/**
 * The server's marketplace settings for server plugins, or null when it has none (an admin plugin without the server
 * marketplace: 404/405).
 */
export async function getServerMarketplaceInfo(): Promise<ServerMarketplaceInfo | null> {
  try {
    const info = await apiFetch<Json>(SERVER_MARKETPLACE_API);
    if (!isObject(info)) return null;
    return {
      marketplaceUrl: text(info.marketplaceUrl),
      install: info.install === 'listed' || info.install === 'off' ? info.install : 'verified',
      platform: isPlatform(info.platform) ? info.platform : null,
      serverVersion: optionalText(info.serverVersion) ?? null,
      enabled: info.enabled !== false,
    };
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) return null;
    throw err;
  }
}

/**
 * This server's platform: the one the server names, else the platform whose package is the plugin's own, else the one
 * whose registry alone allows the package's name (`@scope/x` npm, `Dotted.PascalCase` NuGet).
 */
export function ownPlatform(info: ServerMarketplaceInfo | null, item?: ServerPluginItem): ServerPlatform | null {
  if (info?.platform) return info.platform;
  if (!item?.platform) return null;
  const own = item.platform.package;
  for (const platform of SERVER_PLATFORMS) {
    if (item.platforms[platform]?.package === own) return platform;
  }
  // A name only one registry allows
  if (/^@/.test(own)) return 'node';
  if (/^[A-Z][A-Za-z0-9]*(\.[A-Z][A-Za-z0-9]*)+$/.test(own)) return 'dotnet';
  return null;
}

/** One page (1-based) of the marketplace's server plugins for this server's platform matching `query`; `refresh` as in `searchMarketplace`. */
export async function searchServerPlugins({ query = '', page = 1, pageSize = 20, refresh = false }: { query?: string; page?: number; pageSize?: number; refresh?: boolean } = {}): Promise<ServerPluginPage> {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (query.trim()) params.set('query', query.trim());
  if (refresh) params.set('refresh', '1');
  const res = await apiFetch<Json>(`${SERVER_MARKETPLACE_API}/plugins?${params}`);
  const items = Array.isArray(res?.items) ? res.items.filter(isObject).map(readServerPluginItem) : [];
  return {
    items,
    total: typeof res?.total === 'number' ? res.total : items.length,
    page: typeof res?.page === 'number' ? res.page : page,
    pageSize: typeof res?.pageSize === 'number' ? res.pageSize : pageSize,
  };
}

/** A server plugin's details: every platform's versions, readme, settings. */
export async function getServerPlugin(name: string): Promise<ServerPluginDetails> {
  return readDetails(await apiFetch<Json>(`${SERVER_MARKETPLACE_API}/plugins/${encodeURIComponent(name)}`));
}

const isSetupState = (value: unknown): value is PluginSetupState => value === 'pending' || value === 'skipped' || value === 'done';

const STATUSES: readonly string[] = ['loaded', 'pending', 'failed', 'skipped', 'removed', 'needs-configuration', 'needs-dependencies'];

function readInstalled(p: Json): InstalledServerPlugin {
  const name = p.name as string;
  return {
    name,
    package: text(p.package) || name,
    version: text(p.version),
    title: text(p.title) || name,
    ...(optionalText(p.icon) ? { icon: p.icon as string } : {}),
    ...(optionalText(p.description) ? { description: p.description as string } : {}),
    ...(optionalText(p.installedAt) ? { installedAt: p.installedAt as string } : {}),
    ...(optionalText(p.installedBy) ? { installedBy: p.installedBy as string } : {}),
    status: STATUSES.includes(text(p.status)) ? (p.status as InstalledServerPluginStatus) : 'pending',
    loadedVersion: typeof p.loadedVersion === 'string' ? p.loadedVersion : null,
    ...(optionalText(p.error) ? { error: p.error as string } : {}),
    ...(p.updateAvailable === true ? { updateAvailable: true } : {}),
    ...(Array.isArray(p.missing) ? { missing: p.missing.filter((m): m is string => typeof m === 'string') } : {}),
    ...(optionalText(p.settings) ? { settings: p.settings as string } : {}),
    ...readCapabilities(p),
    ...readDeclarations(p),
    ...readDependencyFields(p),
    ...(p.auto === true ? { auto: true } : {}),
    ...(isSetupState(p.setup) ? { setup: p.setup } : {}),
  };
}

/** The Config page at a server plugin's settings provider (`settings`, else the provider named after the plugin). */
export function serverPluginSettingsPath(plugin: { name: string; settings?: string }): string {
  return `/system/config?${new URLSearchParams({ provider: plugin.settings ?? plugin.name })}`;
}

/** The server plugins installed from the marketplace and how they run; none on servers without it (404/405). */
export async function getInstalledServerPlugins(): Promise<InstalledServerPlugin[]> {
  let res: unknown;
  try {
    res = await apiFetch<unknown>(`${SERVER_MARKETPLACE_API}/installed`);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) return [];
    throw err;
  }
  const list = Array.isArray(res) ? res : isObject(res) && Array.isArray(res.items) ? res.items : [];
  return list.filter(isObject).filter(p => typeof p.name === 'string' && p.name).map(readInstalled);
}

function readChange(value: unknown): ServerPluginChangeResult {
  if (!isObject(value)) return { restartRequired: true };
  return {
    ...(typeof value.name === 'string' ? readInstalled(value) : {}),
    restartRequired: value.restartRequired !== false,
    ...(typeof value.changed === 'boolean' ? { changed: value.changed } : {}),
    ...(optionalText(value.previousVersion) ? { previousVersion: value.previousVersion as string } : {}),
    ...(Array.isArray(value.installed)
      ? { installedPlugins: value.installed.filter(isObject).filter(p => typeof p.name === 'string').map(p => ({ name: p.name as string, version: text(p.version) })) }
      : {}),
  };
}

const list = <T>(value: unknown, read: (item: Json) => T | null): T[] =>
  Array.isArray(value) ? value.filter(isObject).map(read).filter((item): item is T => item !== null) : [];
const named = (item: Json) => (typeof item.name === 'string' && item.name ? item.name : null);

/** A plan as the server sent it, every list present (empty when left out). */
export function readPlan(value: unknown, action: ServerPluginPlanAction, name: string): ServerPluginPlan | null {
  if (!isObject(value)) return null;
  const plugin = isObject(value.plugin) ? value.plugin : {};
  const conflicts = list(value.conflicts, c => (typeof c.id === 'string' && c.id ? {
    id: c.id,
    ...(optionalText(c.kind) ? { kind: c.kind as string } : {}),
    reason: text(c.reason) || 'missing',
    ...(optionalText(c.range) ? { range: c.range as string } : {}),
    ...(optionalText(c.found) ? { found: c.found as string } : {}),
    ...(Array.isArray(c.requiredBy) ? { requiredBy: c.requiredBy.filter((r): r is string => typeof r === 'string') } : {}),
    ...(optionalText(c.message) ? { message: c.message as string } : {}),
  } : null));
  const item = (i: Json) => {
    const n = named(i);
    return n ? {
      name: n,
      ...(optionalText(i.package) ? { package: i.package as string } : {}),
      ...(optionalText(i.version) ? { version: i.version as string } : {}),
      ...(optionalText(i.from) ? { from: i.from as string } : {}),
      ...(optionalText(i.range) ? { range: i.range as string } : {}),
      ...(Array.isArray(i.requiredBy) ? { requiredBy: i.requiredBy.filter((r): r is string => typeof r === 'string') } : {}),
    } : null;
  };
  return {
    action: value.action === 'update' || value.action === 'remove' || value.action === 'install' ? value.action : action,
    ok: value.ok !== false && conflicts.length === 0,
    plugin: { name: text(plugin.name) || name, ...(optionalText(plugin.version) ? { version: plugin.version as string } : {}), ...readCapabilities(plugin) },
    install: list(value.install, item),
    update: list(value.update, item),
    satisfied: list(value.satisfied, s => {
      const n = named(s);
      return n ? {
        name: n,
        ...(optionalText(s.version) ? { version: s.version as string } : {}),
        ...(optionalText(s.range) ? { range: s.range as string } : {}),
        ...(optionalText(s.source) ? { source: s.source as string } : {}),
      } : null;
    }),
    optional: list(value.optional, o => {
      const n = named(o);
      return n ? { name: n, ...(optionalText(o.range) ? { range: o.range as string } : {}), installed: o.installed === true } : null;
    }),
    capabilities: list(value.capabilities, c => (typeof c.capability === 'string' && c.capability ? {
      capability: c.capability,
      providedBy: Array.isArray(c.providedBy) ? c.providedBy.filter((p): p is string => typeof p === 'string') : [],
    } : null)),
    conflicts,
    dependents: list(value.dependents, d => {
      const n = named(d);
      return n ? {
        name: n,
        ...(optionalText(d.version) ? { version: d.version as string } : {}),
        ...(optionalText(d.range) ? { range: d.range as string } : {}),
      } : null;
    }),
  };
}

/**
 * What installing, updating or removing `name` brings with it and what stops it; null on servers without
 * dependencies (404/405: they install, update and remove as before).
 */
export async function getServerPluginPlan(action: ServerPluginPlanAction, name: string, version?: string | null): Promise<ServerPluginPlan | null> {
  const params = new URLSearchParams({ action, name });
  if (version) params.set('version', version);
  try {
    return readPlan(await apiFetch<unknown>(`${SERVER_MARKETPLACE_API}/plan?${params}`), action, name);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) return null;
    throw err;
  }
}

/**
 * Installs this server's package of `name` (the newest compatible version unless `version`); it runs after a restart.
 * `dependencies`: true installs the plugins it requires first, false installs it alone; left out on servers without
 * dependencies.
 */
export async function installServerPlugin(name: string, version?: string, options: { dependencies?: boolean } = {}): Promise<ServerPluginChangeResult> {
  return readChange(await apiFetch<unknown>(`${SERVER_MARKETPLACE_API}/installed`, {
    method: 'POST',
    body: JSON.stringify({
      name,
      ...(version ? { version } : {}),
      ...(options.dependencies !== undefined ? { dependencies: options.dependencies } : {}),
    }),
  }));
}

/**
 * Updates `name` to `version`, or the newest compatible one; `changed: false` when it already was. `force` updates
 * although plugins that require it do not accept the new version.
 */
export async function updateServerPlugin(name: string, version?: string, options: { force?: boolean } = {}): Promise<ServerPluginChangeResult> {
  return readChange(await apiFetch<unknown>(`${SERVER_MARKETPLACE_API}/installed/${encodeURIComponent(name)}`, {
    method: 'PUT',
    body: JSON.stringify({ ...(version ? { version } : {}), ...(options.force ? { force: true } : {}) }),
  }));
}

/** Uninstalls `name`; it keeps running until the restart. `force` removes it although other plugins require it. */
export async function removeServerPlugin(name: string, options: { force?: boolean } = {}): Promise<ServerPluginChangeResult> {
  const query = options.force ? '?force=true' : '';
  return readChange(await apiFetch<unknown>(`${SERVER_MARKETPLACE_API}/installed/${encodeURIComponent(name)}${query}`, { method: 'DELETE' }));
}

/** What went wrong with a server plugin request, for the message the Console shows. */
export type ServerPluginErrorKind = 'unreachable' | 'integrity' | 'unverified' | 'forbidden' | 'incompatible' | 'setup' | 'unavailable' | 'clash'
  | 'dependency-conflict' | 'has-dependents' | 'breaks-dependents' | 'dependency-failed' | 'other';

const DEPENDENCY_CODES: readonly string[] = ['dependency-conflict', 'has-dependents', 'breaks-dependents'];

/**
 * An install with dependencies that stopped part-way (`code: "dependency-failed"`, with the failing dependency's own
 * status): the plugin that failed, what was installed before it, and the server's message.
 */
export function serverErrorDependencyFailure(err: unknown): { failed: string; installed: string[]; error: string } | null {
  if (!(err instanceof ApiError)) return null;
  try {
    const body: unknown = JSON.parse(err.body);
    if (!isObject(body) || body.code !== 'dependency-failed') return null;
    const name = (v: unknown) => (typeof v === 'string' ? v : isObject(v) && typeof v.name === 'string' ? v.name : '');
    const version = (v: unknown) => (isObject(v) && typeof v.version === 'string' && v.version ? ` ${v.version}` : '');
    const failed = Array.isArray(body.failed) ? body.failed.map(name).filter(Boolean).join(', ') : name(body.failed);
    const installed = Array.isArray(body.installed) ? body.installed.filter(v => name(v)).map(v => `${name(v)}${version(v)}`) : [];
    return { failed, installed, error: text(body.error) };
  } catch {
    return null;
  }
}

/** The `code` of a JSON error body (`{ error, code }`), when the server sent one. */
export function serverErrorCode(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  try {
    const body: unknown = JSON.parse(err.body);
    return isObject(body) && typeof body.code === 'string' ? body.code : null;
  } catch {
    return null;
  }
}

/** The plan (`dependency-conflict`, `breaks-dependents`) or the dependents (`has-dependents`) a 409 carries. */
export function serverErrorPlan(err: unknown, action: ServerPluginPlanAction, name: string): ServerPluginPlan | null {
  if (!(err instanceof ApiError)) return null;
  try {
    const body: unknown = JSON.parse(err.body);
    if (!isObject(body)) return null;
    if (isObject(body.plan)) return readPlan(body.plan, action, name);
    if (Array.isArray(body.dependents)) {
      // `has-dependents` lists them as names or as `{ name, version, range }`
      const dependents = body.dependents.map(d => (typeof d === 'string' ? { name: d } : d));
      return readPlan({ action, ok: false, dependents }, action, name);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * The kind of a failed server plugin request: 502 the marketplace or registry could not be reached (or the package's
 * sha512 did not match: `integrity`), 403 an unverified publisher (or a missing permission), 400 incompatible, needs
 * setup in code or not available for this platform, 409 a package the host installed in code (or, with a `code`, the
 * dependencies: `dependency-conflict`, `has-dependents`, `breaks-dependents`).
 */
export function serverPluginErrorKind(err: unknown): ServerPluginErrorKind {
  const message = errorText(err).toLowerCase();
  const status = err instanceof ApiError ? err.status : 0;
  const code = serverErrorCode(err);
  if (status === 409 && code && DEPENDENCY_CODES.includes(code)) return code as ServerPluginErrorKind;
  // Any status: the failing dependency's own (502 unreachable, 400 incompatible, ...)
  if (code === 'dependency-failed') return 'dependency-failed';
  if (/integrity|sha512|checksum/.test(message)) return 'integrity';
  if (status === 502 || status === 503 || status === 504 || /unreachable/.test(message)) return 'unreachable';
  if (status === 403) return /verified/.test(message) ? 'unverified' : 'forbidden';
  if (/needs setup in code/.test(message)) return 'setup';
  if (/incompatible|needs server/.test(message)) return 'incompatible';
  if (/not available for/.test(message)) return 'unavailable';
  if (status === 409) return 'clash';
  return 'other';
}

/** The detail after `incompatible: ` or `needs setup in code: ` of a server's message, when it gives one. */
export function serverErrorDetail(err: unknown): string {
  const message = errorText(err);
  const colon = message.indexOf(': ');
  return colon >= 0 ? message.slice(colon + 2) : '';
}

// ---- The setup wizard of a server plugin (GET/PUT /installed/{name}/setup, POST /installed/{name}/setup/skip) ----

const SETUP_STEPS: readonly string[] = ['connections', 'secrets', 'settings', 'permissions'];

/** Whether a plugin's setup is not finished: the wizard can be opened from its card. */
export const setupUnfinished = (plugin: { setup?: PluginSetupState }): boolean => plugin.setup === 'pending' || plugin.setup === 'skipped';

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);

function readSetupView(value: unknown, name: string): PluginSetupView {
  const v = isObject(value) ? value : {};
  const permissions = Array.isArray(v.permissions)
    ? v.permissions.filter(isObject).filter(p => typeof p.name === 'string' && p.name).map(p => ({
      name: p.name as string,
      ...(optionalText(p.description) ? { description: p.description as string } : {}),
      groups: strings(p.groups),
      suggested: strings(p.suggested),
    }))
    : undefined;
  const groups = Array.isArray(v.groups)
    ? v.groups.filter(isObject).filter(g => typeof g.name === 'string' && g.name).map(g => ({
      name: g.name as string,
      ...(optionalText(g.description) ? { description: g.description as string } : {}),
    }))
    : undefined;
  return {
    name: text(v.name) || name,
    title: text(v.title) || name,
    state: isSetupState(v.state) ? v.state : 'pending',
    ...(optionalText(v.intro) ? { intro: v.intro as string } : {}),
    ...(httpUrl(v.docs) ? { docs: httpUrl(v.docs) as string } : {}),
    steps: Array.isArray(v.steps)
      ? v.steps.filter(isObject).filter(s => SETUP_STEPS.includes(text(s.id))).map(s => ({ id: s.id as PluginSetupStepId, keys: strings(s.keys) }))
      : [],
    entries: Array.isArray(v.entries) ? (v.entries.filter(isObject).filter(e => typeof e.key === 'string') as unknown as PluginSetupView['entries']) : [],
    missing: strings(v.missing),
    ...(permissions ? { permissions } : {}),
    ...(groups ? { groups } : {}),
    applied: v.applied !== false,
    preload: v.preload !== false,
    restartRequired: v.restartRequired !== false,
  };
}

const setupPath = (name: string) => `${SERVER_MARKETPLACE_API}/installed/${encodeURIComponent(name)}/setup`;

/** The setup plan and state of an installed server plugin. 404 `no-setup` rejects as an ApiError. */
export async function getPluginSetup(name: string): Promise<PluginSetupView> {
  return readSetupView(await apiFetch<unknown>(setupPath(name)), name);
}

/** The keys a 400 names as still missing when a save with `finish` was refused (`missing`, or the per-key `errors`). */
export function setupMissingKeys(err: unknown): string[] {
  if (!(err instanceof ApiError) || err.status !== 400) return [];
  try {
    const body: unknown = JSON.parse(err.body);
    if (!isObject(body)) return [];
    if (Array.isArray(body.missing)) return strings(body.missing);
    return isObject(body.errors) ? Object.keys(body.errors) : [];
  } catch {
    return [];
  }
}

/**
 * Saves a step's answers (and grants; `finish` marks the setup done). Rejects with the config providers'
 * `ConfigValidationError` (400 per-key errors) or the `ApiError` of another failure (409 `vault-read-only`, 400 with
 * the missing keys on `finish`, 403, 404). Resolves with the refreshed view.
 */
export async function savePluginSetup(name: string, save: PluginSetupSave): Promise<PluginSetupView> {
  try {
    return readSetupView(await apiFetch<unknown>(setupPath(name), { method: 'PUT', body: JSON.stringify(save) }), name);
  } catch (err) {
    throw configValidationError(err) ?? err;
  }
}

/** Marks the setup skipped (the plugin stays installed, `needs-configuration` as it was). */
export async function skipPluginSetup(name: string): Promise<void> {
  await apiFetch<unknown>(`${setupPath(name)}/skip`, { method: 'POST' });
}
