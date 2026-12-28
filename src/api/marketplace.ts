import { errorText } from '@qodalis/console-kit';
import { ApiError } from './client';
import { CONSOLE_PLUGINS_PROVIDER, consoleFetch } from './consoleCompat';
import { configValidationError } from './config';
import type {
  ConfigHints,
  ConfigItemField,
  ConfigValue,
  MarketplaceConfigEntry,
  MarketplaceFile,
  MarketplaceInstallOptions,
  MarketplaceInstallResult,
  MarketplaceInfo,
  MarketplaceInstalled,
  MarketplaceInstalledPlugin,
  MarketplacePage,
  MarketplacePluginConfigValues,
  MarketplacePluginDetails,
  MarketplacePluginItem,
  MarketplaceServerPackage,
  MarketplaceVersionInfo,
} from '../types';

/**
 * The admin plugin's marketplace endpoints (Console plugins installed at runtime), below the Console's API base
 * (`/api/v1/qcli/console`, `/api/v1/qcli/dashboard` on older servers: see {@link consoleFetch}).
 */
export const MARKETPLACE_PATH = '/marketplace';

export {
  CONSOLE_INSTALL_PERMISSION as INSTALL_PERMISSION,
  CONSOLE_PLUGINS_PROVIDER,
  EXTENSIONS_CHANGED_EVENT,
  canInstallConsolePlugins,
} from './consoleCompat';

/** The Config page at an installed Console plugin's settings. */
export function pluginSettingsPath(id: string): string {
  return `/system/config?${new URLSearchParams({ provider: CONSOLE_PLUGINS_PROVIDER, section: id })}`;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const optionalText = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);

function readFiles(value: unknown): MarketplaceFile[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isObject).filter(f => typeof f.path === 'string').map(f => ({
    path: f.path as string,
    ...(typeof f.integrity === 'string' ? { integrity: f.integrity } : {}),
    ...(typeof f.size === 'number' ? { size: f.size } : {}),
  }));
}

/** `{ node: '@x/y', dotnet: 'X.Y' }` (the contract) or `[{ ecosystem, name }]` (the marketplace's own list). */
function readServerPackages(value: unknown): MarketplaceServerPackage[] {
  if (Array.isArray(value)) {
    return value.filter(isObject).filter(p => typeof p.name === 'string').map(p => ({
      platform: text(p.platform) || text(p.ecosystem),
      name: p.name as string,
    }));
  }
  if (isObject(value)) {
    return Object.entries(value)
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && !!entry[1])
      .map(([platform, name]) => ({ platform, name }));
  }
  return [];
}

const CONFIG_TYPES: ReadonlySet<string> = new Set(['string', 'number', 'boolean', 'string[]', 'enum', 'json', 'duration', 'url', 'connection']);

function readValidation(value: unknown): MarketplaceConfigEntry['validation'] | undefined {
  if (!isObject(value)) return undefined;
  const rules: NonNullable<MarketplaceConfigEntry['validation']> = {
    ...(typeof value.min === 'number' ? { min: value.min } : {}),
    ...(typeof value.max === 'number' ? { max: value.max } : {}),
    ...(typeof value.pattern === 'string' ? { pattern: value.pattern } : {}),
    ...(Array.isArray(value.options) ? { options: value.options.filter((o): o is string => typeof o === 'string') } : {}),
    ...(value.required === true ? { required: true } : {}),
  };
  return Object.keys(rules).length > 0 ? rules : undefined;
}

type Scalar = string | number | boolean | null;
const isScalar = (v: unknown): v is Scalar => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const nonEmpty = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

/** A `visibleWhen` condition: the forms it has (`equals`, `in`, `notEmpty`, `startsWith`, `anyOf`) on a `key`, or `anyOf` alone; what is malformed is dropped. */
function readVisibleWhen(value: unknown): ConfigHints['visibleWhen'] | undefined {
  if (!isObject(value)) return undefined;
  const key = nonEmpty(value.key);
  const out: NonNullable<ConfigHints['visibleWhen']> = {};
  if (key) out.key = key;
  if (Array.isArray(value.in)) out.in = value.in.filter(isScalar);
  if ('equals' in value && isScalar(value.equals)) out.equals = value.equals;
  if (typeof value.notEmpty === 'boolean') out.notEmpty = value.notEmpty;
  if (typeof value.startsWith === 'string') out.startsWith = value.startsWith;
  else if (Array.isArray(value.startsWith)) out.startsWith = value.startsWith.filter((p): p is string => typeof p === 'string');
  if (Array.isArray(value.anyOf)) out.anyOf = value.anyOf.map(readVisibleWhen).filter((c): c is NonNullable<typeof c> => c !== undefined);
  // A condition on no setting and without `anyOf` says nothing
  return key || out.anyOf ? out : undefined;
}

function readChoices(value: unknown): ConfigHints['choices'] | undefined {
  if (!isObject(value) || !nonEmpty(value.provider)) return undefined;
  const params = isObject(value.params)
    ? Object.fromEntries(Object.entries(value.params).filter((e): e is [string, string | number | boolean] => e[1] !== null && isScalar(e[1])))
    : undefined;
  return { provider: value.provider as string, ...(params && Object.keys(params).length ? { params } : {}), ...(value.allowCustom === true ? { allowCustom: true } : {}) };
}

function readConnection(value: unknown): ConfigHints['connection'] | undefined {
  if (!isObject(value)) return undefined;
  const types = Array.isArray(value.types) ? value.types.filter((t): t is string => typeof t === 'string') : [];
  return { ...(nonEmpty(value.kind) ? { kind: value.kind as string } : {}), ...(types.length ? { types } : {}), ...(value.optional === true ? { optional: true } : {}) };
}

function readItems(value: unknown): ConfigHints['items'] | undefined {
  if (!isObject(value) || !Array.isArray(value.fields)) return undefined;
  const fields = value.fields.filter(isObject).filter(f => nonEmpty(f.key) && typeof f.type === 'string' && CONFIG_TYPES.has(f.type)).map((f): ConfigItemField => {
    const validation = readValidation(f.validation);
    const choices = readChoices(f.choices);
    const connection = readConnection(f.connection);
    const visibleWhen = readVisibleWhen(f.visibleWhen);
    return {
      key: f.key as string,
      ...(nonEmpty(f.label) ? { label: f.label as string } : {}),
      ...(nonEmpty(f.description) ? { description: f.description as string } : {}),
      type: f.type as ConfigItemField['type'],
      ...(f.default !== undefined ? { default: f.default as ConfigValue } : {}),
      ...(validation ? { validation } : {}),
      ...(nonEmpty(f.placeholder) ? { placeholder: f.placeholder as string } : {}),
      ...(nonEmpty(f.unit) ? { unit: f.unit as string } : {}),
      ...(choices ? { choices } : {}),
      ...(connection ? { connection } : {}),
      ...(visibleWhen ? { visibleWhen } : {}),
    };
  });
  return fields.length ? { fields, ...(nonEmpty(value.keyField) ? { keyField: value.keyField as string } : {}) } : undefined;
}

/** The presentation hints of a manifest entry (`placeholder`, `unit`, `group`, `advanced`, `visibleWhen`, `choices`, `connection`, `items`); what is malformed is dropped. */
function readHints(e: Record<string, unknown>): ConfigHints {
  const visibleWhen = readVisibleWhen(e.visibleWhen);
  const choices = readChoices(e.choices);
  const connection = readConnection(e.connection);
  const items = readItems(e.items);
  return {
    ...(nonEmpty(e.placeholder) ? { placeholder: e.placeholder as string } : {}),
    ...(nonEmpty(e.unit) ? { unit: e.unit as string } : {}),
    ...(nonEmpty(e.group) ? { group: e.group as string } : {}),
    ...(e.advanced === true ? { advanced: true } : {}),
    ...(visibleWhen ? { visibleWhen } : {}),
    ...(choices ? { choices } : {}),
    ...(connection ? { connection } : {}),
    ...(items ? { items } : {}),
  };
}

/** `{ entries }` of a version or plugin; entries without a key or with an unknown type (a `secret`) are dropped. */
export function readPluginConfig(value: unknown): { entries: MarketplaceConfigEntry[] } | undefined {
  if (!isObject(value) || !Array.isArray(value.entries)) return undefined;
  const entries = value.entries.filter(isObject)
    .filter(e => typeof e.key === 'string' && e.key && typeof e.type === 'string' && CONFIG_TYPES.has(e.type))
    .map((e): MarketplaceConfigEntry => {
      const validation = readValidation(e.validation);
      return {
        key: e.key as string,
        ...(optionalText(e.label) ? { label: e.label as string } : {}),
        ...(optionalText(e.description) ? { description: e.description as string } : {}),
        type: e.type as MarketplaceConfigEntry['type'],
        default: (e.default ?? null) as ConfigValue,
        ...(validation ? { validation } : {}),
        ...(readHints(e) as Partial<MarketplaceConfigEntry>),
      };
    });
  return entries.length > 0 ? { entries } : undefined;
}

/** The Console API version of a record: `consoleApi`, or `dashboardApi` as servers and marketplaces before the rename send it. */
function consoleApiOf(value: Json): number | undefined {
  if (typeof value.consoleApi === 'number') return value.consoleApi;
  return typeof value.dashboardApi === 'number' ? value.dashboardApi : undefined;
}

function readVersion(value: Json): MarketplaceVersionInfo {
  const config = readPluginConfig(value.config);
  return {
    version: text(value.version),
    ...(typeof value.publishedAt === 'string' ? { publishedAt: value.publishedAt } : {}),
    ...(consoleApiOf(value) !== undefined ? { consoleApi: consoleApiOf(value) } : {}),
    files: readFiles(value.files),
    ...(typeof value.deprecated === 'string' && value.deprecated ? { deprecated: value.deprecated } : {}),
    ...(config ? { config } : {}),
  };
}

/**
 * `installed` of a marketplace item: `{ version, source }`; a server before `source` sent `{ version }` for marketplace
 * installs only. Null when it is not installed.
 */
export function readInstalled(value: unknown): MarketplaceInstalled | null {
  if (!isObject(value)) return null;
  if (value.source === 'code') return { version: typeof value.version === 'string' && value.version ? value.version : null, source: 'code' };
  return typeof value.version === 'string' ? { version: value.version, source: 'marketplace' } : null;
}

/** A marketplace item with the server's annotations; missing fields get safe defaults (not installed, not allowed). */
export function readPluginItem(value: Json): MarketplacePluginItem {
  const publisher = isObject(value.publisher) ? value.publisher : {};
  const installed = readInstalled(value.installed);
  const requires = isObject(value.requires) && typeof value.requires.serverPackage === 'string'
    ? { serverPackage: value.requires.serverPackage, installed: value.requires.installed === true }
    : null;
  const name = text(value.name);
  return {
    name,
    title: text(value.title) || text(value.shortName) || name,
    description: text(value.description),
    ...(optionalText(value.icon) ? { icon: value.icon as string } : {}),
    publisher: { name: text(publisher.name), verified: publisher.verified === true },
    latest: typeof value.latest === 'string' ? value.latest : typeof value.version === 'string' ? value.version : null,
    installed,
    updateAvailable: value.updateAvailable === true,
    allowed: value.allowed === true,
    ...(optionalText(value.blockedReason) ? { blockedReason: value.blockedReason as string } : {}),
    requires,
  };
}

function readDetails(value: Json): MarketplacePluginDetails {
  const config = readPluginConfig(value.config);
  return {
    ...readPluginItem(value),
    readme: text(value.readme),
    ...(config ? { config } : {}),
    versions: Array.isArray(value.versions) ? value.versions.filter(isObject).map(readVersion).filter(v => v.version) : [],
    serverPackages: readServerPackages(value.serverPackages),
    ...(optionalText(value.homepage) ? { homepage: value.homepage as string } : {}),
    ...(optionalText(value.repository) ? { repository: value.repository as string } : {}),
    ...(optionalText(value.license) ? { license: value.license as string } : {}),
  };
}

/**
 * The server's marketplace settings, or null when it has none (no admin plugin marketplace: 404/405): the Console
 * then shows no Marketplace tab content but a note.
 */
export async function getMarketplaceInfo(): Promise<MarketplaceInfo | null> {
  try {
    const info = await consoleFetch<Json>(MARKETPLACE_PATH);
    if (!isObject(info)) return null;
    const install = info.install === 'listed' || info.install === 'off' ? info.install : 'verified';
    return {
      marketplaceUrl: text(info.marketplaceUrl),
      install,
      consoleApi: consoleApiOf(info) ?? 1,
    };
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) return null;
    throw err;
  }
}

/**
 * One page (1-based) of the marketplace's Console plugins matching `query`. `refresh` asks the Plugin store to look
 * again instead of answering from its cache (a Refresh click; the server honours it at most once every 10 seconds).
 */
export async function searchMarketplace({ query = '', page = 1, pageSize = 20, refresh = false }: { query?: string; page?: number; pageSize?: number; refresh?: boolean } = {}): Promise<MarketplacePage> {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (query.trim()) params.set('query', query.trim());
  if (refresh) params.set('refresh', '1');
  const res = await consoleFetch<Json>(`${MARKETPLACE_PATH}/plugins?${params}`);
  const items = Array.isArray(res?.items) ? res.items.filter(isObject).map(readPluginItem) : [];
  return {
    items,
    total: typeof res?.total === 'number' ? res.total : items.length,
    page: typeof res?.page === 'number' ? res.page : page,
    pageSize: typeof res?.pageSize === 'number' ? res.pageSize : pageSize,
  };
}

/** A plugin's details: readme, versions with their files, server packages. */
export async function getMarketplacePlugin(name: string): Promise<MarketplacePluginDetails> {
  return readDetails(await consoleFetch<Json>(`${MARKETPLACE_PATH}/plugins/${encodeURIComponent(name)}`));
}

/** The Console plugins installed from the marketplace; none on servers without the marketplace (404/405). */
export async function getMarketplaceInstalled(): Promise<MarketplaceInstalledPlugin[]> {
  let res: unknown;
  try {
    res = await consoleFetch<unknown>(`${MARKETPLACE_PATH}/installed`);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) return [];
    throw err;
  }
  const list = Array.isArray(res) ? res : isObject(res) && Array.isArray(res.items) ? res.items : [];
  return list.filter(isObject).filter(p => typeof p.name === 'string').map(p => ({
    name: p.name as string,
    version: text(p.version),
    title: text(p.title) || (p.name as string),
    ...(optionalText(p.icon) ? { icon: p.icon as string } : {}),
    id: text(p.id),
    ...(optionalText(p.installedAt) ? { installedAt: p.installedAt as string } : {}),
    ...(optionalText(p.installedBy) ? { installedBy: p.installedBy as string } : {}),
    ...(p.updateAvailable === true ? { updateAvailable: true } : {}),
    ...(typeof p.hasConfig === 'boolean' ? { hasConfig: p.hasConfig } : {}),
  }));
}

/**
 * The settings a plugin's version declares: the version's own, else the plugin's (its latest version's). `version`
 * defaults to the latest.
 */
export function versionConfig(details: MarketplacePluginDetails, version = details.latest): MarketplaceConfigEntry[] {
  const record = details.versions.find(v => v.version === version);
  if (record?.config) return record.config.entries;
  // The plugin's own `config` is its latest version's
  return !record || version === details.latest ? (details.config?.entries ?? []) : [];
}

function readInstallResult(value: unknown): MarketplaceInstallResult {
  if (!isObject(value)) return {};
  const dropped = Array.isArray(value.configDropped) ? value.configDropped.filter((k): k is string => typeof k === 'string') : [];
  return { ...(value as MarketplaceInstallResult), configDropped: dropped };
}

/**
 * Sends an install or update; settings that do not validate reject with the config providers'
 * {@link ConfigValidationError} (400 per-key errors), any other failure with its {@link ApiError}.
 */
async function sendInstall(path: string, method: 'POST' | 'PUT', body: Json): Promise<MarketplaceInstallResult> {
  try {
    return readInstallResult(await consoleFetch<unknown>(path, { method, body: JSON.stringify(body) }));
  } catch (err) {
    throw configValidationError(err) ?? err;
  }
}

const installBody = ({ version, config }: MarketplaceInstallOptions): Json => ({
  ...(version ? { version } : {}),
  ...(config && Object.keys(config).length > 0 ? { config } : {}),
});

/** Installs `name`: the latest fitting version unless `version`, with `config` applied (only the settings given). */
export function installMarketplacePlugin(name: string, options: MarketplaceInstallOptions = {}): Promise<MarketplaceInstallResult> {
  return sendInstall(`${MARKETPLACE_PATH}/installed`, 'POST', { name, ...installBody(options) });
}

/**
 * Updates `name` to `version`, or the latest fitting one, with `config` applied over the stored settings that still fit
 * (the others are reset and listed in `configDropped`).
 */
export function updateMarketplacePlugin(name: string, options: MarketplaceInstallOptions = {}): Promise<MarketplaceInstallResult> {
  return sendInstall(`${MARKETPLACE_PATH}/installed/${encodeURIComponent(name)}`, 'PUT', installBody(options));
}

/** An installed plugin's settings: its stored values over the defaults (`{}` for a plugin without settings). */
export async function getInstalledPluginConfig(name: string): Promise<MarketplacePluginConfigValues> {
  const res = await consoleFetch<unknown>(`${MARKETPLACE_PATH}/installed/${encodeURIComponent(name)}/config`);
  return {
    values: isObject(res) && isObject(res.values) ? (res.values as Record<string, ConfigValue>) : {},
    version: isObject(res) && typeof res.version === 'string' ? res.version : null,
  };
}

export function removeMarketplacePlugin(name: string): Promise<void> {
  return consoleFetch(`${MARKETPLACE_PATH}/installed/${encodeURIComponent(name)}`, { method: 'DELETE' });
}

/** What went wrong with a marketplace request, for the message the Console shows. */
export type MarketplaceErrorKind = 'unreachable' | 'unverified' | 'integrity' | 'clash' | 'forbidden' | 'other';

/**
 * The kind of a failed marketplace request: 502 the marketplace or its CDN could not be reached (or a file's sha384
 * did not match: `integrity`), 403 a publisher that is not verified (or a missing permission), 409 an extension id
 * already taken.
 */
export function marketplaceErrorKind(err: unknown): MarketplaceErrorKind {
  const message = errorText(err).toLowerCase();
  const status = err instanceof ApiError ? err.status : 0;
  if (/integrity|sha384|checksum/.test(message)) return 'integrity';
  if (status === 502 || status === 503 || status === 504 || /unreachable/.test(message)) return 'unreachable';
  if (status === 403) return /verified/.test(message) ? 'unverified' : 'forbidden';
  if (status === 409) return 'clash';
  return 'other';
}
