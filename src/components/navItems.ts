import { cliHasPermission } from '@qodalis/cli-core';
import type { ConsoleExtensionInfo } from '@qodalis/console-kit';
import type { MessageKey } from '../i18n';

/** Id of the navigation drawer (the menu button's `aria-controls`). */
export const NAV_DRAWER_ID = 'nav-drawer';

/** Sections of the navigation, in order (the desktop sidebar lists the items in this order, without headings). */
export const NAV_GROUPS = ['general', 'activity', 'data', 'settings'] as const;
export type NavGroup = (typeof NAV_GROUPS)[number];

export const NAV_GROUP_LABELS: Record<NavGroup, MessageKey> = {
  general: 'nav.groupGeneral',
  activity: 'nav.groupActivity',
  data: 'nav.groupData',
  settings: 'nav.groupSettings',
};

export interface NavItem {
  path: string;
  /** The Console's own pages: a message key. */
  label?: MessageKey;
  /** Extensions: their title in the reader's language. */
  title?: string;
  /** A character, or (extensions) an image URL. */
  icon: string;
  group: NavGroup;
  /** Place within its section (default 100), shared with the extensions' `order`. */
  order?: number;
  /**
   * The permission the page's API needs on a protected server (beyond `admin:access`, which every Console user
   * holds): the item is hidden from users without it. Extensions are filtered by their own `permission` instead.
   */
  permission?: string;
  /**
   * Found by the command palette, left out of the menu and never the page a path belongs to: a tab of another page
   * (Configuration, a tab of System).
   */
  paletteOnly?: boolean;
}

/** The items a user holding `permissions` may open (wildcard-aware, as the server matches them). */
export function permittedNavItems(items: readonly NavItem[], permissions: readonly string[]): NavItem[] {
  return items.filter(item => !item.permission || cliHasPermission(permissions, item.permission));
}

/** The item's text: its translated label, or an extension's title. */
export function navItemText(item: NavItem, t: (key: MessageKey) => string): string {
  return item.label ? t(item.label) : (item.title ?? item.path);
}

/** Path of an extension's page (`/x/<id>`, docs/extensions.md). */
export const extensionPath = (id: string) => `/x/${id}`;

/** Extensions the Console shows as a tab of another page instead of a page of their own (`/x/tokens` is `/system/tokens`). */
const EMBEDDED_EXTENSIONS: Record<string, string> = { tokens: '/system/tokens' };

/** Where an extension's page is opened: its tab when the Console embeds it, else `/x/<id>`. */
export const extensionHome = (id: string) => EMBEDDED_EXTENSIONS[id] ?? extensionPath(id);

/** Whether the Console shows the extension as a tab (it has no entry in the menu). */
export const isEmbeddedExtension = (id: string) => id in EMBEDDED_EXTENSIONS;

/** The contract's groups mapped to the drawer's sections. */
const EXTENSION_GROUPS: Record<string, NavGroup> = {
  overview: 'general',
  operations: 'activity',
  data: 'data',
  insights: 'data',
  access: 'settings',
  system: 'settings',
};

/** An extension's title in `locale` (`pt-BR`, then `pt`), else its default title. */
export function extensionTitle(extension: ConsoleExtensionInfo, locale: string): string {
  const titles = extension.titles ?? {};
  const base = locale.split('-')[0];
  return titles[locale] ?? titles[base] ?? extension.title;
}

/** The group of extensions listed in the account menu (the signed-in user's own pages) instead of the sidebar. */
export const ACCOUNT_GROUP = 'account';

/** The extensions of the account menu, by `order` (default 100), then the server's order. */
export function accountExtensions(extensions: readonly ConsoleExtensionInfo[]): ConsoleExtensionInfo[] {
  return extensions
    .filter(e => e.group === ACCOUNT_GROUP)
    .map((extension, index) => ({ extension, index }))
    .sort((a, b) => (a.extension.order ?? 100) - (b.extension.order ?? 100) || a.index - b.index)
    .map(({ extension }) => extension);
}

/**
 * The Console's items and the extensions, by section (`NAV_GROUPS`), then `order` (default 100), then the
 * Console's own pages before extensions, in their listed and the server's order. Account-menu extensions are not
 * among them, nor are extensions an administrator hid from the menu (`menu: false`; the palette still lists them).
 */
export function withExtensions(
  items: readonly NavItem[],
  extensions: readonly ConsoleExtensionInfo[],
  locale: string,
  /** Keep the extensions hidden from the menu (the command palette lists every page). */
  includeHidden = false,
): NavItem[] {
  const extra = extensions.filter(e => e.group !== ACCOUNT_GROUP && (includeHidden ? true : e.menu !== false && !isEmbeddedExtension(e.id))).map((extension): NavItem => ({
    path: extensionHome(extension.id),
    title: extensionTitle(extension, locale),
    icon: extension.icon ?? '◆',
    group: EXTENSION_GROUPS[extension.group ?? 'system'] ?? 'settings',
    order: extension.order,
    // A tab of System: found by the palette, not a page of the menu and not the page its path belongs to
    ...(isEmbeddedExtension(extension.id) ? { paletteOnly: true } : {}),
  }));
  return [...items.filter(item => includeHidden || !item.paletteOnly), ...extra]
    .map((item, index) => ({ item, index }))
    .sort((a, b) =>
      NAV_GROUPS.indexOf(a.item.group) - NAV_GROUPS.indexOf(b.item.group)
      || (a.item.order ?? 100) - (b.item.order ?? 100)
      || a.index - b.index)
    .map(({ item }) => item);
}

/** An image icon (an extension's URL) rather than a character. */
export const isImageIcon = (icon: string) => icon.startsWith('/') || /^https?:\/\//i.test(icon);

/**
 * The Console's own pages. `permission` is what the servers require for the page's data beyond `admin:access`
 * (server-node `auth/server-auth-gate.ts` and the admin plugin's `routePermissions`, .NET `QdRoutePolicy`):
 * the terminal runs commands (`POST /execute`), the logs page follows `log:entry` events and the logs socket, and the
 * config API (the Configuration tab of System) answers `GET /config` only with `config:read`. Commands, plugins and events need only `admin:access`.
 */
export const navItems: NavItem[] = [
  { path: '/', label: 'nav.overview', icon: '▣', group: 'general', order: 0 },
  { path: '/commands', label: 'nav.commands', icon: '⌘', group: 'general', order: 10 },
  { path: '/plugins', label: 'nav.plugins', icon: '⚙', group: 'general', order: 20 },
  // The web CLI over the server's commands: every server has it (an OS shell is only its `ssh` command)
  { path: '/terminal', label: 'nav.terminal', icon: '>', group: 'general', order: 30, permission: 'commands:execute' },
  // Plugins' pages (jobs 10, audit 30) come before these
  { path: '/events', label: 'nav.events', icon: '⚡', group: 'activity', order: 40, permission: 'events:read' },
  { path: '/logs', label: 'nav.logs', icon: '📜', group: 'activity', order: 50, permission: 'logs:read' },
  // Tabs: Server and Health (any Console user), Configuration (`config:read`), Cache (`cache:read`, on a server that has the
  // cache API); the page shows only the tabs the user may read. The palette lists the Configuration tab as a page of its own.
  { path: '/system/config', label: 'config.title', icon: '⚙', group: 'settings', order: 50, permission: 'config:read', paletteOnly: true },
  // Where a person looks for server configuration: right after Configuration (a tab of System), before System itself
  // Tabs of System (they were pages of the menu): found by the palette by name; /connections and /secrets redirect here
  { path: '/system/connections', label: 'nav.connections', icon: '⇄', group: 'settings', order: 60, permission: 'connections:read', paletteOnly: true },
  { path: '/system/secrets', label: 'nav.secrets', icon: '🔑', group: 'settings', order: 70, permission: 'secrets:read', paletteOnly: true },
  // Last in the menu, after every plugin's page of the section (those default to 100)
  { path: '/system', label: 'nav.system', icon: '▤', group: 'settings', order: 1000 },
];

/** The items by section, in `NAV_GROUPS` order, keeping their order within a section; empty sections are left out. */
export function groupNavItems(items: readonly NavItem[]): { group: NavGroup; items: NavItem[] }[] {
  return NAV_GROUPS
    .map(group => ({ group, items: items.filter(item => item.group === group) }))
    .filter(section => section.items.length > 0);
}

/** The item a path belongs to (its own page or one below it, e.g. a job under /jobs), or null. */
export function navItemFor(pathname: string, items: readonly NavItem[] = navItems): NavItem | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return items.find(item => item.path === '/') ?? null;
  return items
    .filter(item => !item.paletteOnly && item.path !== '/' && (path === item.path || path.startsWith(`${item.path}/`)))
    .sort((a, b) => b.path.length - a.path.length)[0] ?? null;
}
