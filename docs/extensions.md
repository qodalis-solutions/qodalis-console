# Console extensions

Status: contract, 2026-11-23. Lets a server plugin add its own pages to the admin Console without
the Console knowing about it: the plugin registers an **extension**, serves its UI bundle, and the
Console loads that bundle at runtime and mounts it as a page. First user: the plugin store's
moderation page (private `cli-marketplace` repo), which therefore is not part of this repository.

## Pieces

| Piece | Where | What |
|---|---|---|
| Registry + endpoint | each server (Node, .NET, Python) | `addConsoleExtension(...)` on the core builder; the admin plugin serves `GET /api/v1/qd/console/extensions` |
| Extension host | this repo, `src/` | reads the list, adds nav items and routes, loads and mounts bundles |
| Kit | this repo, `kit/` workspace, npm `@qodalis/console-kit` | shared components, theme tokens, Tailwind preset, `defineExtension`, types |
| An extension | the plugin's own repo | an ESM bundle built with the kit, served by the plugin |

## 1. Server contract (all three servers)

A plugin (or the host) registers extensions on the server builder; registration order is the order in
the list. Names: Node `builder.addConsoleExtension(ext)`, .NET `builder.AddConsoleExtension(ext)`
(`QdConsoleExtension`), Python `builder.add_console_extension(ext)` (`QdConsoleExtension`). An id registered twice throws; an invalid one throws with the
reason.

`GET /api/v1/qd/console/extensions` (admin plugin, behind the Console's sign-in and `admin:access`, like
`/api/v1/qd/plugins`), JSON, `Cache-Control: no-cache`:

```json
{
  "extensions": [
    {
      "id": "marketplace",
      "title": "Plugin store",
      "titles": { "de": "Plugin-Store" },
      "icon": "🧩",
      "group": "data",
      "order": 100,
      "permission": "marketplace:moderate",
      "entry": "/qd/marketplace/admin/extension.js",
      "styles": ["/qd/marketplace/admin/extension.css"],
      "version": "0.1.0"
    }
  ]
}
```

| Field | Rules |
|---|---|
| `id` | required, `^[a-z0-9][a-z0-9-]{0,39}$`, unique; also the page's path segment |
| `title` | required, 1-40 characters |
| `titles` | optional, language code (`de`, `pt-BR`) → title |
| `icon` | optional: one emoji, or an `http(s)` / root-relative image URL; Console shows a generic icon otherwise |
| `group` | optional nav group: `overview`, `operations`, `data`, `access`, `system` (default `system`); unknown → `system`. `account`: listed in the account menu (the signed-in user's menu, with Sign out) and the command palette instead of the sidebar, e.g. the users plugin's Account page |
| `order` | optional integer, within the group (default 100) |
| `permission` | optional; the page shows only for users holding it (wildcards match, as everywhere) |
| `entry` | required: a root-relative path (`/...`, not `//`) or an `http(s)` URL; the Console loads only same-origin entries |
| `styles` | optional, same rules as `entry`, at most 5 |
| `version` | optional, shown in the page's error panel |
| `widgets` | optional slots the module fills besides its page: `overview` (cards and "Needs attention" items on the Overview), `palette` (command palette entries), `menu` (a count next to the module's menu entry), `panel` (a side panel beside every page), `config` (inputs of the Configuration tab of System by `editor` hint); unknown slots are ignored |
| `search` | optional path below the page ending where search text goes (`/?q=`): the command palette offers "Search <title> for …" and opens `/x/<id><search><text>` |
| `source` | `marketplace` for a Console plugin installed from the plugin store (admin plugin); absent for built-in extensions |
| `package` | optional, the npm package of an extension from the plugin store; the Console otherwise finds it by `id` in `GET /api/v1/qd/console/marketplace/installed` |
| `menu` | `false` when an administrator hid the page from the left menu (the "Show in the left menu" switch on the plugin's page, the `console` config provider's `navigation.hiddenPages`); absent otherwise. A hidden page leaves the sidebar and the drawer, and stays in the command palette, on the Plugins page, on the Overview and at its address. The Console reads the list again on `config:changed` for the `console` provider |

Every extension is returned regardless of the caller's permissions (the list holds no secrets and the
plugin's own API enforces access); the Console filters what it shows. Paths are returned as
registered; the Console resolves root-relative ones against the server's origin and its path prefix
(the same way it resolves its other API URLs). The endpoint is listed nowhere else; a server without it
(404) simply has no extensions.

The plugin serves `entry` and `styles` itself (static files, `Cache-Control` as it likes; a content
hash in the file name or a `?v=` query is recommended). On a protected server those paths must be
public (the bundle is not secret) or behind the same sign-in the Console uses.

## 2. Runtime contract (Console ↔ extension)

The entry is an ES module. Its default export (or a named export `extension`) is:

```ts
export interface ConsoleExtension {
    /** Renders into `element`; returns a cleanup function, or nothing. */
    mount(element: HTMLElement, context: ConsoleExtensionContext): void | (() => void) | Promise<void | (() => void)>;
}
```

The Console: on the first visit to `/x/<id>`, injects the `styles` (`<link rel="stylesheet">`, once),
`import()`s the entry, calls `mount` with a fresh element inside the page (below nothing: the extension
draws its own page header with the kit), calls the cleanup when the page is left, and shows an error
panel (title, the error, version, "Retry") when loading or mounting fails, inside an error boundary.

```ts
export interface ConsoleExtensionContext {
    /** The extension's id and its registration. */
    extension: ConsoleExtensionInfo;
    /** The server's API base, e.g. `https://host` or `https://host/prefix` (no trailing slash). */
    apiBase: string;
    /**
     * fetch against the server: a path (`/api/v1/qd/...`) is resolved against `apiBase`, with the
     * Console's credentials (bearer token or cookie) and JSON headers; a 401 signs the user out as
     * the Console's own requests do.
     */
    fetch(path: string, init?: RequestInit): Promise<Response>;
    user: { id: string; name: string; email?: string };
    permissions: string[];
    /** Wildcard-aware, the same matcher the Console uses. */
    hasPermission(permission: string): boolean;
    /** Current theme and language, with change subscriptions (each returns an unsubscribe). */
    theme: 'light' | 'dark';
    onThemeChange(listener: (theme: 'light' | 'dark') => void): () => void;
    language: string;
    onLanguageChange(listener: (language: string) => void): () => void;
    /** The extension's own routing below `/x/<id>`: `path` is e.g. `/` or `/plugins/abc?tab=log`. */
    path: string;
    navigate(path: string, options?: { replace?: boolean }): void;
    onPathChange(listener: (path: string) => void): () => void;
    /**
     * Server events on the Console's own socket (`/ws/v1/qd/events`): `pattern` is a type (`databases:migration-run`),
     * a prefix (`job:*`) or `*`; the event is the server's message (`{ type, ... }`). Returns an unsubscribe.
     */
    onServerEvent(pattern: string, listener: (event: Record<string, unknown>) => void): () => void;
    /**
     * The settings of a plugin from the plugin store (stored values over the defaults, by key), read before it mounts; `undefined`
     * for built-in extensions, `{}` when they could not be read (the user gets a notice; use your defaults).
     */
    config?: Record<string, unknown>;
    /** The new settings after each change (`config:changed` of its section), live. Returns an unsubscribe. */
    onConfigChange?(listener: (config: Record<string, unknown>) => void): () => void;
    /** The Console's toasts and confirmation dialog. */
    notify(message: string, kind?: 'success' | 'error' | 'info'): void;
    confirm(options: { title: string; message?: string; confirmText?: string; danger?: boolean }): Promise<boolean>;
    /**
     * What is on screen: the Console's route (`/x/flows/runs/42`) and the item the page publishes with `usePageContext`
     * (none while the page has no selection). Always present; a panel reads it to know what the person looks at.
     */
    page(): { route: string; page?: { plugin: string; kind: string; id: string; title: string; data?: unknown } };
    /** Publishes (or, with `undefined`, clears) the page's selection; `usePageContext` calls it. Absent on Consoles before the assistant. */
    setPage?(value: { plugin: string; kind: string; id: string; title: string; data?: unknown } | undefined): void;
    /** The address of a Console route under the base the Console is served at, for a link that opens in a new tab. Optional. */
    hrefFor?(route: string): string;
    /** Shows the page behind a panel again so it loads its data anew (it mounts again). Optional. */
    reloadPage?(): void;
    /** Tells the other extensions that data changed: runs every `onDataChanged` handler; true when the routed page in view has one (panels and widgets do not count). Optional. */
    notifyDataChanged?(): boolean;
    /** Subscribes to that signal (read your data again); `useLiveReload` and `useServerEvents` do it, ignoring their `filter` for it. Optional. */
    onDataChanged?(handler: () => void): () => void;
    /** Opens a Console route (`/x/flows/runs/9`) in the page behind a panel; `navigate` only goes below the extension's own page. Optional. */
    openRoute?(route: string): void;
    /** The Console's version, for compatibility checks. */
    consoleVersion: string;
    /** The context API version (1); bumped only on breaking changes. */
    apiVersion: 1;
}
```

### Settings of plugins from the plugin store

A Console plugin from the plugin store declares its settings in its package.json (`qodalis.config.entries`, the
config providers' entry model without `secret`; example and rules in [kit/README.md](../kit/README.md#settings-of-a-plugin-from-the-plugin-store)).
The admin plugin makes them the config provider `console-plugins`, one section per installed plugin (section id =
the extension id, entries with the version's defaults), validated as every config provider is (400
`{ error: 'validation failed', errors: { key: message } }`, 409 versions, audit, `config:changed`).

- **Install and update** (Plugins page, Store tab): the confirmation lists the version's settings, editable with the
  Configuration tab's inputs and checked with its validators while typing; Install (Update) stays disabled while any is
  invalid. Install starts from the defaults, Update from the current values (`GET .../installed/{name}/config`; a value
  the new version no longer accepts shows its new default). Only changed settings are sent, as `config` of
  `POST /installed` or `PUT /installed/{name}`: untouched keys keep following the plugin's defaults (a new version's
  default applies) or keep their stored values. The server's per-key errors show under their fields and the dialog
  stays open; after an update the notice names the settings the server reset (`configDropped`). When the settings
  cannot be read the dialog says so and installs with the defaults (an update then shows no fields).
- **Details**: a Settings table of the latest version (key, type, default, rule).
- **Installed**: each plugin from the plugin store with a section links to it, `/system/config?provider=console-plugins&section=<id>` (the Configuration tab of the System page opens the provider under either id);
  the Configuration tab of System scrolls to the section given by `section=` and outlines it, or notes that there is none.
- **Runtime**: before mounting a page or Overview card with `source: "marketplace"`, the Console reads
  `GET /api/v1/qd/console/marketplace/installed/{name}/config` (`{ values, version }`; `{name}` is the `package`
  the extension list sends with it, no other lookup) and passes `values` as
  `context.config`; on `config:changed` with provider `console-plugins` or `console-plugins` and the extension's id as section it reads
  them again and calls the `onConfigChange` listeners when they changed. A failed first read mounts the plugin with
  `config: {}` and an error notice (the plugin applies its own defaults); a failed later read keeps the last values,
  also with a notice. Built-in extensions get `config: undefined` and no request.

### Server plugins from the plugin store

The Plugins page's Store tab switches between **Console plugins** and **Server plugins**, kept in the URL
(`/plugins?tab=marketplace&kind=server`). Server plugins come from the admin plugin's
`/api/v1/qd/server/marketplace` (`GET /` with this server's `platform`, `GET /plugins`, `GET /plugins/{name}`,
`GET /installed`, `POST /installed`, `PUT`/`DELETE /installed/{name}`, 202 with `restartRequired`):

- **Cards**: Node, Python and .NET badges with this server's platform highlighted (from `GET /`, else the platform
  whose package is the plugin's own), the installed version and an available update, "Not available for <platform>"
  without a package for this server, "Incompatible" with the plugin store's reason, "Needs setup in code"
  (`autoInstall: false`) with its reason and a link to the homepage, repository or plugin store page.
- **Install, Update, Remove** need `plugins:install` (not `console:install`). The confirmation says the plugin runs
  code in the server process with full rights, names the publisher and the package, and that a restart applies it.
  Afterwards "Restart the server to apply" with Restart server (`server:restart` on a server that can restart itself);
  the restart banner follows `server:restart-required`. Errors: 502 unreachable or integrity mismatch, 403 unverified
  or forbidden, 400 incompatible, needs setup in code or not available, 409 the host's own package.
  A plugin answered with `status: "needs-configuration"` opens its settings provider (`settings`) on the Configuration tab of System.
- **Details**: each platform's package and versions, the install command of each platform with a copy button, the
  plugin's settings and the start of its readme.
- **Installed tab**: the plugin store's server plugins (listed once, not again among the host's packages) with a
  Store badge, their status (loaded, runs after a restart, failed with the error of the last start, skipped,
  removed, needs configuration with the `missing` settings and Configure, which opens the `settings` provider), Update
  and Remove. Plugins added in code (`GET /plugins/installed` with `source: "code"`) show needs-configuration and
  Configure too; packages with `source: "marketplace"` are listed only in the plugin store section.
  `server:plugins-changed` reloads both lists.
- **Configuration tab**: an entry's `origin` is shown: `code` ("Set in code", or "From code" next to the store's kind: the
  default, which a saved value overrides; no reset), `setting` ("Saved"); `required: true` entries are marked
  Required, or "Required: not set yet" without a value.

### Setup wizard of a server plugin

A server plugin installed from the plugin store that needs setup opens a **setup wizard** right after the install (spec
`web-cli/docs/superpowers/specs/2026-12-30-plugin-setup-wizard-design.md`). Console plugins have none: their install
dialog already shows their settings. The wizard is derived from the settings the plugin's package.json already declares
(`qodalis.config.entries`), so every published plugin gets it without being republished. A plugin **needs setup** when
a declared setting is `required` with an empty default, or has type `connection` or `secret` (or is `sensitive`), or
the manifest has a `qodalis.setup` block with an `intro` or at least one permission. A plugin with none of these
installs as before.

```json
"qodalis": {
  "kind": "server",
  "config": { "entries": [ ... ] },
  "setup": {
    "intro": "Weather needs an Open-Meteo region and a cache connection.",
    "intros": { "ro": "..." },
    "docs": "https://example.com/weather/setup",
    "permissions": [{ "name": "weather:read", "description": "See the weather page", "groups": ["users"] }]
  }
}
```

- `intro` (at most 500 characters of plain text, `intros` per language) is shown on the first step, `docs` (an `https`
  link) as "Setup guide". `permissions` (at most 20) are offered on the last step with the listed `groups` preselected;
  a group the server does not have is dropped, and the step is left out without a users plugin or when the person
  cannot grant. A malformed block is ignored.
- The **server** turns the manifest into the steps, in this order, each left out when empty: Connections (`connection`
  settings; a required one starts as the connection the server resolves, an explicit answer the person can change, and must be picked when none resolves), Secrets (`secret` or `sensitive`), Settings (the others; `advanced` ones behind "Show advanced", grouped
  by `group`, hidden by `visibleWhen` as on the Configuration tab), Permissions. A Finish page always closes it, with
  Restart server for a server plugin. Authors shape the wizard with the settings' `group`, `advanced` and `visibleWhen`.
- Routes (`plugins:install`, under `/api/v1/qd/server/marketplace`): `GET /installed/{name}/setup` (the plan and
  state, 404 `no-setup` without setup), `PUT /installed/{name}/setup` (`{ values, grants, finish }`, a step at a time;
  400 per-key errors as everywhere, 400 with the missing keys when `finish` is refused, 409 `vault-read-only`),
  `POST /installed/{name}/setup/skip`. The install result and `GET /installed` carry `setup`: `pending`, `skipped` or
  `done` (absent without setup).
- Where it opens: after the install (and, for a Console plugin installed with its server plugin, after both
  installs); from the Plugins page by **Continue setup** on a card (and the plugin's page) that shows "Setup not
  finished" while `setup` is `pending` or `skipped`. Skip setup, the close button and Escape mark it `skipped` and the
  plugin stays as it was (`needs-configuration`, with Configure). A plugin that has to load once before it can be set
  up (`preload: false`) shows an explanation and Restart server instead of fields.
- Secrets are typed or taken from a saved secret; the picker's **New secret…** saves a shared secret (name and value)
  without leaving the wizard.

### Overview cards, attention items and palette entries

A module registered with `widgets: ["overview"]` is loaded when the Overview opens; its `overview` export
adds:

- `cards`: `{ id, size, mount, path? }` with `size` `stat` (the row of figures at the top, render a `StatCard`),
  `half` (two per row on wide screens) or `full` (across). Each card is mounted with the module's context,
  `path` `/`; its `navigate` opens the module's page (`navigate('/?at=…')` → `/x/<id>/?at=…`). A click anywhere
  on a card opens the module's page (`/x/<id>`), plus the card's `path` when it declares one (relative to the
  module's page, e.g. `/?tab=runs`); Enter on the focused card does the same, and Ctrl/Cmd+click or middle-click
  opens a new tab. A click that starts on a button, link or input inside the card is the card's own and does not
  navigate, so cards with their own navigation keep working. The stat cards sit in a grid of at most four columns.
- `attention(context)`: `Promise<AttentionItem[]>`, `{ id, level: 'error' | 'warning', title, detail?, time?,
  path? }`, asked when the Overview opens and every minute; merged with the log's errors under "Needs
  attention" (errors first, then newest), each linking to `/x/<id><path>`.

With `widgets: ["palette"]` the module is loaded when the command palette opens and `palette(context)`
gives `{ id, label, hint?, icon?, path }` entries, listed under the module's title.

```tsx
export default defineExtension(JobsPage, {
  overview: {
    cards: [{ id: 'active', size: 'stat', component: ActiveJobsCard }, { id: 'runs', size: 'full', component: RunsChart }],
    attention: async (context) => failingJobs(createApi(context.fetch)),
  },
  palette: async (context) => (await createApi(context.fetch).get<Job[]>('/api/v1/qd/jobs')).map(toEntry),
});
```

### A side panel

With `widgets: ["panel"]` the extension's `panel` adds a button to the menu that opens a column beside every page (full screen on a phone; the open panel and its width are kept in the browser). The extension exposes it as `ConsolePanelMount`:

```ts
interface ConsolePanelMount {
    label: string; labels?: Record<string, string>; icon?: string; shortcut?: string; // e.g. 'Mod+J'
    badge?(context: ConsoleExtensionContext): Promise<number | undefined>;
    /** Renders the panel into `element`; `onClose` closes it. Returns the cleanup. */
    mount(element: HTMLElement, context: ConsoleExtensionContext, onClose: () => void): () => void;
}
```

The Console mounts a panel through `ConsolePanelMount` (`mount`). `panel.component` is still accepted: `defineExtension(App, { panel: { label, icon, shortcut, component } })` takes a React component `({ context, onClose })` and wraps it in a `ConsolePanelMount` (it mounts the component in a React root of the module). `badge(context)` puts a count on the button (`undefined` or 0 shows nothing).

As for a page, the Console mounts it (the module's own React renders it, never the Console's) into an element carrying the module's style scope, loads the module's settings first, moves focus to the panel's first control, gives focus back to the opening button on close, and shows the failure with "Retry" if `mount` throws. `defineExtension(App, { panel: { label, component } })` builds `mount` from a React component (`defineExtension` is the way to write one).

#### What a panel can read and do

- **`context.page()`** is always there: `{ route, page? }`, the Console's route and the item the page on screen published. A page publishes it with the kit's `usePageContext({ plugin, kind, id, title, data? })` (for example the flows module: `{ plugin: 'flows', kind: 'flow', id }`). The value is cleared when the page unmounts; of several components that publish at once, the one rendered last counts. On a Console before the assistant `usePageContext` does nothing.
- **`context.notifyDataChanged()`** and **`context.onDataChanged(handler)`** (optional): after a change a panel signals it; a page that uses `useLiveReload` or `useServerEvents` refetches (debounced, whatever its `filter`), and when the page in view subscribed to nothing the panel falls back to `reloadPage()`. Raw `onServerEvent` listeners do not get the signal.
- **`context.reloadPage()`**, **`context.openRoute(route)`** and **`context.hrefFor(route)`** (optional; check before use) let a panel refresh the page behind it after a change, open another Console page there, and link to one.
- **`streamEvents(context, path, { after?, signal, onEvent, onState? })`** reads a server-sent event stream (`event:`, `id:` as `seq`, `data:` as JSON) over `context.fetch`, with the Console's credentials. It ends when `signal` aborts or the server answers 401, 403 or 404. When the connection drops it waits (one second, growing to 15) and opens the stream again with `after=<last seq>`; a `seq` is never delivered twice.

```tsx
const abort = new AbortController();
void streamEvents(context, `/api/v1/qd/ai/conversations/${id}/events`, {
  after: lastSeq,
  signal: abort.signal,
  onEvent: ({ seq, type, data }) => apply(type, data),
});
// abort.abort() when the panel unmounts
```

### A count next to the menu entry

With `widgets: ["menu"]` the module is loaded when the Console starts and `menuBadge(context)` gives a number (`null` or `0`: nothing is
shown) for what waits for the person, shown as a pill next to its entry in the sidebar and the phone menu; the link is named "<title>, <n>
waiting" for screen readers and a count above 99 reads `99+`. `menuBadgeEvents` lists server event patterns (`task:*`) that ask it again
(at most every 2 seconds); it is also asked every 30 seconds. It is never asked of a person without the module's `permission`, and a
failing badge never breaks the menu.

```tsx
export default defineExtension(TasksPage, {
  menuBadge: async (context) => (await (await context.fetch('/api/v1/qd/tasks/my-work/count')).json()).total,
  menuBadgeEvents: ['task:*', 'flow:task-*'],
});
```

### Config editors

The Configuration tab picks each entry's input from its `type` (`string`, `number`, `boolean`, `string[]`, `enum`,
`secret`, `json`, `duration`, `url`). An entry can ask for a richer one with an `editor` hint (`cron`, `origins`,
`code`, ...): a module registered with `widgets: ["config"]` is loaded when the Configuration tab of System opens, and its
`configEditors` export (`{ [hint]: mount }`) renders every entry with that hint. `mount(element, props, context)`
gets `{ entry, value, onChange, disabled, error? }` and returns `{ update(props), unmount() }`; the page calls
`update` on every change. The value it reports goes through the entry's validation and the diff before saving, like
any other input. A hint no module fills falls back to the type's input; secrets always use the secret input.
Inside the Console, `registerConfigEditor(hint, Component)` (`src/pages/config/configEditors.ts`) does the same.

```tsx
export default defineExtension(SchedulerPage, {
  configEditors: { cron: ({ value, onChange, disabled }) => <CronPicker value={String(value ?? '')} onChange={onChange} disabled={disabled} /> },
});
```

Styling: the Console keeps its theme as CSS custom properties on `:root` (the same tokens
`src/theme/tokens.ts` defines). Extensions style with those variables only (through the kit's Tailwind
preset and components), so they follow light/dark and the host's colours with no code. Their utility classes are
scoped: the extension's Tailwind config sets `important: extensionScope('<id>')` (the kit's `EXTENSION_SCOPE` and
`EXTENSION_ID_ATTRIBUTE`: `:is(.qd-extension[data-qd-ext="<id>"], .qd-extension:not([data-qd-ext], [data-qd-overlays]))`), the
Console puts the class and `data-qd-ext="<extension id>"` on every element it mounts an extension, an Overview card
or a Config editor into, and the kit's overlays render into a body-level element with the same class and id
(`defineExtension` turns this on and takes the id from the module's build, else from the mount's context). Unscoped classes in an extension's
stylesheet would override the Console's own layout (its responsive grids) on every page once the stylesheet is
loaded, and the class alone would let one extension's utilities override another's (each stylesheet has the same
`.hidden` and `sm:table-cell`; the later one wins), so each extension applies only inside its own mounts. Official
modules share `modules/tailwind.module.js`, which takes the id from the package name
(`@qodalis/console-module-<id>`) or `qodalis.extensionIds` in package.json. The `:not([data-qd-ext])` part keeps an
extension built with the attribute working on a Console without it, and an extension built before it (scoped by the
class alone) works as before on this Console, but its own utilities still apply in every extension's mount.

## 3. The kit (`@qodalis/console-kit`)

A workspace of this repo (`kit/`), versioned with the Console, published with it. The Console imports the same
components from it, so built-in pages and extensions look the same.

### The shared runtime (Console API 2)

Since 3.7.0 the Console gives React, React DOM and the kit to the modules it loads, once, instead of every module
bundling its own copy (weather was 257 kB of which 20 kB its own code). The Console builds the registry lazily in its own
chunk and provides it before the first module's `import()` (`src/runtime/`, awaited by `loadExtension`, which every
load of a module's entry goes through: pages, panels, Overview cards, palette entries, menu badges, Config editors):

```ts
globalThis[Symbol.for('qodalis.console.runtime')] = Object.freeze({   // defined once: not writable, not configurable, not enumerable
    api: 2,
    kitVersion: '3.7.0',                                               // the Console's (and its kit's) version
    modules: { 'react': {…}, 'react/jsx-runtime': {…}, 'react-dom': {…}, 'react-dom/client': {…}, '@qodalis/console-kit': {…} },  // frozen shallow copies of the namespaces
});
```

A module is built for it with the kit's Vite plugin (`qodalisConsoleRuntime` of `@qodalis/console-kit/vite`, see the kit
README), which turns those five imports into shims reading the registry; the module's package.json says
`"qodalis": { "consoleApi": 2 }`. The shims check the registry when the module is loaded: no registry or `api` < 2 is
*"This page needs Qodalis Console 3.7.0 or newer."*, a Console older than the kit the module was built with is *"This
page needs Qodalis Console <built with> or newer (this one is <kitVersion>)."*; the extension page shows the message as
it is (not translated). The rule: **a module needs a Console at least as new as its kit**; a newer Console runs older
modules. Modules built the old way (their own React and kit, no plugin) keep loading unchanged, with the hosted code
editor as before, and can run next to runtime modules.

Because one kit now serves the Console's pages and every module at once, the kit holds no per-bundle state that matters:
the style scope of overlays comes from the React tree (`OverlayScopeContext`, set by each mount), the module's ids from
its build through `defineExtension` (`scopeIds`), the language from the mount's `KitProvider`.

- `defineExtension(App)`: the `ConsoleExtension` for a React component; mounts a React root with
  the context in a provider and re-renders on theme, language and path changes. `useConsole()`
  returns the context; `useApi()` gives `get/post/put/patch/del` helpers returning parsed JSON and
  throwing `{ status, error }`; `useServerEvents(patterns, reload)` calls `reload` after server events (a burst
  makes one call), for pages that stay live; `useExtensionConfig()` gives the settings of a plugin from the plugin store and
  renders again when they change; `useOpenSocket()` opens a ticketed WebSocket to a server path (see the kit README).
- `defineExtension(App, { serverPlugin })`: the server plugin serving the page's API (`{ id, title, packages: { node,
  python, dotnet }, api, codeOnly? }`). The page's `fetch` watches the `api` route (the one it loads first): answered
  404 without a JSON `{ error }` (Express's "Cannot GET" page, an empty .NET 404, FastAPI's `detail`), the page is
  replaced by "This page needs the server plugin …" with a button opening Plugins → Store → Server plugins on
  it (`/plugins?tab=marketplace&kind=server&q=<id>`; none when `codeOnly`) and the packages to add in code. No request
  of its own. Every official module declares it (`src/serverPlugin.ts`) and the same packages in its package.json
  (`qodalis.serverPackages`, which the plugin store reads for `requires`); a test keeps them equal.
- Errors: `errorText(error)` never shows a raw body: a JSON `{ error }` (or `message`, `detail`, `title`) as its
  message, an HTML error page as its `<pre>`, `<h1>` or `<title>` text, else `HTTP 404 Not Found`;
  `responseErrorText(status, statusText, body)` for an `Error` built from a response (`createApi` uses it).
  `accessDenied(error)` recognises a refusal (a 403 status, `forbidden: missing permission …`, `permission denied: …`)
  and the permission it names; `ErrorState` then shows `NoAccessState` ("You don't have access to this page", the
  missing permission) instead of a failure, and a `compact` one "Missing permission: …" as its reason.
- Components: the Console's shared building blocks (page header, buttons and button groups,
  badge, card/stat card, data table with sorting and pagination, modal, confirm dialog, dropdown menu,
  select, tabs, input/textarea, empty and error states, spinner, mono panel, ...), moved from
  `src/components` into the kit with the same props.
- Theme: `tokens` (the CSS variable names), `kit/tailwind-preset` (colours, radii, fonts mapped to the
  variables), `kit/styles.css` (base classes the components need).
- Hooks shared with the Console: `useAsync(fetcher, deps)` (data, loading, error, refetch, quiet
  refresh), `useLiveReload(patterns, reload, { filter, paused, delay })` on the Console's events,
  `usePaging`, `useQueryPaging` (page and size kept in the URL, for lists the server pages), `useClampPage`, `fetchAllPages`, `useStoredState`; charts: `LineChart`, `ColumnChart`, `ChartCard`, `ChartLegend`.
- Panels and page context: `usePageContext(value)` (a page publishes what it shows), `streamEvents(context, path, options)` (server-sent events with reconnect by `seq`), `Markdown` and `OutputBlocks` (renders output v2 blocks: text, table, key-value, code, diff, callout); types `ConsolePanel`, `ConsolePanelMount`, `PageContextValue`, `StreamEvent`.
- Types: `ConsoleExtension`, `ConsoleExtensionContext`, `ConsoleExtensionInfo`, `OverviewCard`,
  `AttentionItem`, `PaletteEntry`, `ConsolePluginConfig`, `ConsolePluginConfigEntry`, `ConsoleExtensionConfig`.
- Texts: `useTranslations(messages)` / `createTranslations(messages, language)` with `defineMessages` per
  namespace: each extension ships its own messages (plural rules, dates, numbers, relative times, English
  fallback); the Console's own texts stay in the Console and are never shared with plugins.

### Forms

Save buttons are disabled while their form is invalid. Build forms with the kit's `useForm` (rules: `required`, `minLength`,
`maxLength`, `pattern`, `httpUrl`, `email`, `integer`, `number`, `json`, `custom`; cross-field `validate`), `FormField` (label,
hint, error once touched or after a save attempt, `aria-invalid`/`aria-describedby`), `SubmitButton` (disabled while invalid
or saving, with the reason "Fill in: …") and `FormDialog`. A server 400 with `field` shows under that field. Details and an
example: the kit's README, "Forms".

## Names before the rename to Qodalis Console

The admin UI was called the dashboard before the rename. The kit's `Dashboard*` names (`useDashboard`, `fakeDashboard`,
`DashboardExtension*`, `DashboardMount`, `DashboardOverview`, `DashboardPluginConfig*`, `DashboardTheme`) and the context's
`dashboardVersion` were removed in 3.1.0; use the Console names (`useConsole`, `fakeConsole`, `ConsoleExtension*`, ...,
`consoleVersion`). The servers answer at the Console names only: `/api/v1/qd/console/...`, the permission
`console:install`, the event `console:extensions-changed` and the config provider `console-plugins`. The Plugin store's wire
value for Console plugins stays `dashboard` (`kind=dashboard`; the Console reads it as `console`).

## Security

Extensions run as code in the Console's page with the signed-in user's rights, like the Console
itself: only same-origin entries are loaded, and only what the server's plugins register (the host
decides which plugins it mounts). The context's `fetch` never sends credentials to another origin.

## Plugin-shipped modules

The pages of server plugins are not part of the Console: each is a module (`modules/<name>`, npm
`@qodalis/console-module-<name>`, versioned with the Console) built with the kit, embedded by the
plugin that serves its API in each server (Node, .NET, Python) and registered when the plugin is mounted, so a
server shows a page only when it has the plugin. The pages are served at `/qd/modules/<id>` (databases at
`/qd/databases`).

| Module | Plugin | Page | Overview / palette |
|---|---|---|---|
| `jobs` | jobs | `/x/jobs`, a job `/x/jobs/<id>` | active jobs stat, runs of the last 24 hours, failing jobs as attention items; jobs in the palette; search |
| `audit` | audit (users) | `/x/audit` | search |
| `filesystem` | filesystem | `/x/filesystem` | |
| `flows` | flows | `/x/flows` (the list; the builder, detail, runs and import follow in later releases) | |
| `data-explorer` | data explorer | `/x/data-explorer` | |
| `tokens` | users | `/system/tokens` (the API tokens tab of System; `/x/tokens` redirects) | |
| `users` | users | `/x/users` (users, groups, sessions); registered again as `account` (group `account`): `/x/account` in the account menu | search |
| `databases` | databases | `/x/databases` | databases stat; unreadable databases, problems and pending migrations as attention items |
| `weather` | weather | `/x/weather`, a place `/x/weather?place=<place>` | the default location's condition and temperature |
| `docker` | docker | `/x/docker` (`?tab=`, `?host=`, `?container=`, `?stack=`) | running / total containers of the default host, CPU and memory trends, unhealthy and restarting ones; "Needs attention": unhealthy containers and out-of-memory kills |
| `content` | content | `/x/content` (`?tab=`, `?article=<id>` or `new`; list filters `?status=`, `?kind=`, `?language=`, `?category=`, `?tag=`, `?source=`, `?q=`, `?sort=`) | |
| `messaging` | messaging | `/x/messaging` (`?tab=`, `?message=<id>`, `?edit=<key>&editChannel=&editLanguage=`; log filters `?status=`, `?channel=`, `?to=`, `?template=`, `?tag=`, `?from=`) | |
| `site` | site | `/x/site` (the sites), a site `/x/site/<site>` (`?tab=pages\|menus\|media\|forms\|theme\|versions\|redirects\|settings`, list filters `?q=`, `?state=`, `?status=`, `?form=`), the page editor `/x/site/<site>/pages/<page>` | |

The Console itself keeps what every server has: sign-in, layout and navigation, the Overview (server
figures, resources, log errors, live events, and the modules' cards), terminal, commands, plugins,
configuration, events, logs and the extension host. Its old routes (`/jobs`, `/jobs/<id>`, `/audit`,
`/filesystem`, `/data-explorer`, `/tokens`) redirect to the modules' pages.
