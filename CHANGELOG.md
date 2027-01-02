# Change Log

This document records all notable changes to `@qodalis/console` (before the rename `@qodalis/cli-server-dashboard`), Qodalis Console, the admin UI of the Qodalis CLI servers.
This project adheres to [Semantic Versioning](https://semver.org/). Each version has a `## <version>` section; when the version reaches `main`, its section becomes the GitHub release notes (`tools/release-notes.js`).

## 3.8.0

- **The Console loads faster.** The script every page loads went from 495 KB to about 178 KB gzipped. The terminal's code (about 271 KB gzipped) is fetched when you open the terminal panel, not on every page: a hidden panel is drawn as its small tab by the Console itself and looks the same as before, and a panel you left open or collapsed loads at once. The Console loads the texts of the language you use (about 35 KB gzipped) instead of all eleven, and the terminal loads only the CLI language pack of that language.
- **Console API 2, the shared runtime.** The Console now gives React and the kit to the modules. A module built with `qodalisConsoleRuntime` from `@qodalis/console-kit/vite` holds only its own code: the sixteen modules went from about 4.7 MB to 2.1 MB gzipped together. Modules built the old way keep working, each with its own copy of React. A module built for the runtime needs Console 3.8.0 or newer and says so on an older one (the page shows "This page needs Qodalis Console 3.8.0 or newer."). The extensions guide and the kit's README describe how to build a module for the runtime.
- **Fixed:** the SQL editor pulled CodeMirror into every module built the old way; it no longer does.
- **CI:** size budgets (`npm run check:sizes`, `tools/size-budgets.json`) fail a build when the entry script, the terminal, a language's texts, the runtime or a module grows past its budget.
- **Qodalis CLI 3.8.0:** the terminal runs on Qodalis CLI 3.8.0 (new look, restored tabs and floating panel came with 3.7.0).
- **Action needed:** none for an installed Console. Authors of modules: rebuild with `qodalisConsoleRuntime` to make them smaller; a module built that way cannot be used with a Console older than 3.8.0.

## 3.7.0

- **Terminal with the new look of Qodalis CLI 3.7.0.** The terminal page and the panel beside every page now run Qodalis CLI 3.7.0: new colours for the default and light themes, a one-line welcome banner, the prompt `path ❯`, the new output view and the new input controls. A theme you chose with the `theme` command is kept.
- **Panel tabs come back after a reload.** The tabs of the terminal panel (their names, order, the active one and the pane layout) are restored, per browser, and the panel has the new tab features: reorder the tabs, reopen the last closed one, and the shortcuts Alt+1…9, Alt+T, Alt+W, Alt+Shift+T and Alt+Shift+←/→ while focus is in the panel. Running commands and the scrollback are not kept.
- **Floating panel.** The panel can also be a free window (choose it in the panel's position menu). The Console remembers that choice like the other sides; a floating panel covers the page instead of taking room from it.
- **Released with Qodalis CLI 3.7.0.** This release carries that version of the CLI packages; the Console, the kit, the modules and the portal move to 3.7.0.
- **Action needed:** none. No setting, API or data changes.

## 3.6.1

- **Different words in seven languages, after you update.** The interface text of the Console was reviewed by a native-level editor per language, and a few words people already know changed. **Jobs and Tasks** used one word in seven languages (Spanish, Korean, French, Portuguese, Chinese, Russian and Italian); each now has its own word, so a job and a task are no longer mixed up. **Portuguese** is Brazilian Portuguese throughout (the last European forms are gone). **Russian** says «Задание» for a job, and the dead letters carry the same name on both tabs of Events. **Spanish** dead letters are «Mensajes muertos» everywhere. **German** flows pages say "Flow", as the steps and statistics already did. **Portuguese** flow steps are «etapa»; **Italian** says «passo» for a step and «vault» for a vault; **Korean** uses one wording for the passphrase, the queue actions and the other terms; **French** job statuses agree with «job». If you use the Console in one of these languages, you will see different words on the Jobs, Tasks, Flows and Events pages.
- **Jobs page.** The English labels are in sentence case.
- **Menu.** The Reports page sits in the **Data** section of the menu; it was under Settings.
- **Docs site (console.qodalis.com).** Every page is now also in the ten other languages (111 pages in each, after the plugin sections, the guides, Upgrading and the AI assistant pages), each read by a native-level editor who settled one word per term and used the Console's own labels; diagram labels fit their boxes in every language. The English pages are corrected: menu sections, notes about the Python and .NET ports that were out of date, a wrong .NET snippet, leftover Markdown markers and escaped links, headings that showed a stray `{#id}`, and corrupted characters in a quoted Console message. The Docker guide has its picture again. The site build needs a 10 GB heap, because the translated pages no longer fit in the default.
- **Released together with the Qodalis CLI 3.6.1 packages and the servers 3.6.1.** Every Qodalis package keeps one version, so the Console, the kit, the modules and the portal move to 3.6.1 as well.
- **Embedded terminal.** The terminal of the Console is the web CLI 3.6.1.
- **Action needed:** none. No setting, API or data changes; only the words above differ after the update.

## 3.6.0

- **Assistant panel and page, a better look.** Header with icon buttons and the full title, an empty state with starter questions, tool rows named by the tool with the arguments as a list, one approval card per waiting call (tool name and class, "Run anyway" for destructive calls, the reason on request), a working indicator, copy on answers, scrolling that follows the end only while you read it, a composer that grows with its text; the page is now **Assistant activity** with state badges. A panel opened by the person takes the focus under React StrictMode too, and Retry no longer moves it.
- **Assistant module (`@qodalis/console-module-ai`).** A side panel on every page (`Mod+J`) and the page `/x/ai` (History, Usage) for the server's AI assistant: streamed answers, tool calls as rows, approvals with editable arguments and a preview, the page the person is on as context, attachments, the budget left, and a reload of the page after a change. **Kit and Console:** a panel is exposed as `ConsolePanelMount` (`mount(element, context, onClose)`) and run by the module's own React, as a page is (`defineExtension` builds it from the panel's `component`, with the kit providers); the host moves focus into the panel and back, and shows a failed start with Retry; `context.openRoute(route)` and `context.reloadPage()`; a panel no longer sits under a CLI panel docked right or bottom.
- **Kit: `page()` is now required on `ConsoleExtensionContext`.** A host or a test fake that builds a context must supply it (`fakeConsole` does): it answers `{ route, page? }`, the route on screen and what the page published with `usePageContext({ plugin, kind, id, title, data? })`. The panel slot is mounted through `ConsolePanelMount` (`mount(element, context, onClose)`); `panel.component` is still accepted and `defineExtension` wraps it. `streamEvents(context, path, { after?, signal, onEvent })` reads a server-sent event stream with the Console's credentials and reconnects with the last `seq`. `setPage`, `hrefFor`, `reloadPage` and `openRoute` are optional members of the context.
- **Docs:** the extensions guide (`docs/extensions.md` and the site's extensions page) describes the panel slot, the page context and `streamEvents`; the site has a new section **AI assistant** (overview, setting up with the provider plugins, connections and the effort setting, using it in the Console, the `ai` command of the terminal, approvals and tools) and a card on the "What is the Console" page; the entry page and the extensions page are translated for the new text.
- **Released together with the Qodalis CLI 3.6.0 packages and the servers 3.6.0.** Every Qodalis package keeps one version, so the Console, the kit, the modules and the portal move to 3.6.0 as well.
- **Embedded terminal.** The terminal of the Console is the web CLI 3.6.0.

## 3.5.0

- **Released together with the Qodalis CLI 3.5.0 packages and the servers 3.5.0.** Every Qodalis package keeps one version, so the Console, the kit, the modules and the portal move to 3.5.0 as well.
- **Embedded terminal.** The terminal of the Console is the web CLI 3.5.0.
- **Site themes.** A cover picture that failed to draw is tried again when its address comes back.
- **Overview.** "All clear" no longer shows for a moment before the error log has answered. The kit's `useAsync` reports loading from the render in which its inputs change.
- **Docs site (console.qodalis.com).** Refreshed guides (Getting started, a tour of the Console, using the Console, the site builder and upgrading), search, an "On this page" list, new pictures, and the five entry pages translated in the ten other languages.
- **How the Console works (repo docs).** The text shown for a page that is not enabled is "This page is not available".

## 3.4.0

- **Released together with the Qodalis CLI 3.4.0 packages and the servers 3.4.0.** Every Qodalis package keeps one version, so the Console, the kit, the modules and the portal move to 3.4.0 as well.
- **New: the Site module (`@qodalis/console-module-site`).** The Console gets a Site page, added by the servers' site plugins, to build and run websites. A site has a page tree and a block editor with a live preview and inline editing, menus, a header and footer, shared blocks and page templates, forms with their submissions, texts used in several places, data from collections and data sets, media from Files, redirects, versions with rollback, and settings for general data, search engines and a maintenance mode. Publishing builds the site on the server, or in the browser for a server that cannot render (the Python and .NET servers): the Console fetches the bundle, builds the files and uploads them.
- **Themes.** A Themes screen lists the installed themes with a preview, colour schemes, upload, download, removal and export of a site as a theme. A new site starts from a theme, and a site changes its theme with a preview and an undo. The Store tab lists the themes of the Plugin store with install and update, says before an install whether the store reviewed the scripts of a theme, and lets an administrator trust the scripts of an installed store theme, with who gave the trust and the exact version it applies to.
- **Scripts, plugin blocks and trust.** Owners add analytics presets, external scripts or their own code to a site, with consent categories and the texts of the consent banner. Plugin blocks (block packs of the server plugins) can be switched off per site. When a site is reachable on the same address as the Console, every place that decides about scripts says that a script there could act as an administrator, and the Address screen gets a switch "Keep the Console off this address" for a site with its own domain.
- **Flows, buttons and forms.** A button can start an action (email me, notify me, create a task, call an address, run a flow) chosen from recipes; the Flows tab lists what the site does as sentences with a switch, the last run and its failure; a form shows what happens after someone submits. An account without the permission to read flows sees the same sentences masked, read-only and with the reason.
- **Address.** The Address screen takes a path, the root or the site's own domains with a live check, shows the public address and what a domain without one is worked out from, warns when the public address is not one of the domains, and moves a live site on a server that cannot render only with the publish permission.
- **Plugins page.** Server plugins can declare what they do (blocks for the site builder, scripts for visitors, anonymous routes, calls to other servers): the install confirmation lists it before you confirm, an update says what is new in this version, and cards show it as chips with an icon and a short label.
- **Files.** Previews and thumbnails use short download tickets, so a video or a large image streams instead of loading whole; uploads show their bytes and can be cancelled; single downloads stream to disk where the browser allows it; a PDF opens in a tab; unsaved text in the file editor stays open when a refresh moves the file, and Back and in-app navigation ask first; the file picker shows two columns and its breadcrumbs show the root once. Choosing a file from Files for a site's media says first that the file becomes public (the picker can show a notice above its files).
- **Navigation.** The menu on the left can be collapsed to icons (Ctrl or Cmd with B), and the choice is remembered.
- **Fixes.** The "Next page" and "Previous page" buttons of a pager no longer submit the form they sit in (they closed the dialog of a form that holds a paged list).

## 3.3.0

- **Released together with the Qodalis CLI 3.3.0 packages and the servers 3.3.0.** Every Qodalis package keeps one version, so the Console, the kit, the modules and the portal move to 3.3.0 as well. The Console itself has no change: the Logs page already shows a `seq` store, so it shows the history that the new `logs-seq` plugin of the Node and Python servers keeps in Seq. The servers' release also stops the Docker plugin from listing a folder under `composeRoots` a second time as a `down` stack when its compose file already runs as a project of another name.

## 3.2.0

- **Setup wizard for server plugins from the Plugin store.** A server plugin that needs setup (a required setting without a default, a `connection` or `secret` setting, or a `qodalis.setup` block) opens a wizard right after its install: Connections, Secrets, Settings (advanced ones behind "Show advanced"), Permissions and a Finish page with Restart server. The steps come from the server's plan (`GET /api/v1/qd/server/marketplace/installed/{name}/setup`); each Next saves its step (`PUT`), the server's errors show under the fields, Back keeps the answers. Skip setup, the close button and Escape skip it while it is pending. A required connection must be picked: the wizard starts it with the connection the server resolves (its default) as an explicit answer, and Next stays disabled while nothing is chosen (`none` counts when the setting is optional). A plugin that has to load once first shows an explanation and Restart server. A Console plugin installed together with its server plugin opens the server plugin's wizard after both installs.
- **Plugins page:** a server plugin with unfinished setup shows "Setup not finished" and **Continue setup** on its card, on its page and in its details dialog on the Store tab; the Configure button of the needs-configuration hint becomes Continue setup while setup is unfinished.
- **Kit:** `StepList` is exported; the saved-secret picker of `SecretInput` offers **New secret…** (`allowCreate`, needs `secrets:write`; the new `NewSecretDialog` saves a name and a value without replacing an existing secret).
- **Docs:** "Setup wizard of a server plugin" in the extensions guide (the `qodalis.setup` block and what makes a plugin need setup).
- Works with servers that send `setup`; with older servers nothing changes (no `setup` field, no wizard).

## 3.1.1

- **The site's dark theme has real colours for `--accent-glow`, `--hover` and `--hover-strong`.** The site no longer leaves these variables without a colour in the dark theme.
- **Released together with the Qodalis CLI 3.1.1 packages and the servers 3.1.1.** Every Qodalis package keeps one version, so the Console, the kit, the modules and the portal move to 3.1.1 as well. The servers' release includes a fix for a crash in the Node server's secrets routes. The Console itself has no other change.

## 3.1.0

### Changes that need action

- **The Console is served at `/qd/admin`.** The base path moved from `/qcli/admin`; bookmarks, links and a reverse proxy rule for the old path need the new one. The Console calls the servers at `/api/v1/qd/...`, `/api/qd/...` and `/ws/v1/qd/...` (it needs servers of version 3.1, the ones that renamed their routes from `qcli` to `qd`). The portal, the modules and the OpenAPI document move the same way (`/qd/portal`, `/qd/modules`, `/qd/api`).
- **Sign in again.** The session token is kept under a new name and the old one is not copied; the server invalidates its old tokens anyway (`qd_pat_` replaces `qcli_pat_`).
- **Third-party Console plugins rebuild against `@qodalis/console-kit` 3.1.0.** The styling contract moved from `qcli` to `qd`: the class `.qd-extension`, the attributes `data-qd-ext` and `data-qd-overlays`, the CSS variables `--qd-*`, the build constant `__QD_EXTENSION_IDS__` (`extensionScope()` in the Tailwind config writes the new scope) and the drag type `application/x-qd-step`. A plugin built with a 3.0 kit is not styled by a 3.1 Console until it is rebuilt.
- **The portal package is `@qodalis/server-portal`** (it was `@qodalis/cli-server-portal`). The server plugins that embed the Console are named `@qodalis/server-plugin-<name>`, `qodalis-server-plugin-<name>` and `Qodalis.Server.Plugin.<Name>`; the modules' `qodalis.serverPackages` and `serverPlugin.ts` say so.
- **The old dashboard names are gone.** The Console no longer asks `/api/v1/qd/dashboard/...`, no longer reads the permission `dashboard:install`, the event `dashboard:extensions-changed`, the config provider `dashboard-plugins` or the packages `@qodalis/cli-dashboard-module-<name>`. The Plugin store's wire value `kind: "dashboard"` and its `dashboardApi` field stay (the Console still reads them; it reads the update check's `consolePlugins` only, not `dashboardPlugins`).
- **The kit's deprecated dashboard names are removed:** `useDashboard` → `useConsole`, `fakeDashboard` → `fakeConsole` (`@qodalis/console-kit/testing`), the types `DashboardExtension`, `DashboardExtensionContext`, `DashboardExtensionInfo`, `DashboardExtensionConfig`, `DashboardMount`, `DashboardOverview`, `DashboardTheme`, `DashboardPluginConfig`, `DashboardPluginConfigEntry`, `DashboardPluginConfigType`, `DashboardPluginConfigValue` → the same names with `Console`, and `context.dashboardVersion` → `context.consoleVersion`.
- **Token texts:** the Tokens page and the sign-in help call the variable `QD_TOKEN` and the tokens `qd_pat_…`, and the export header is `X-Qd-Export-Max-Rows`. The secrets export file is `.qd` (`application/vnd.qd.secrets`); restoring a backup still accepts a `.qcli` file exported by 3.0 (the content format did not change).

### What the Console does by itself

- **Preferences are carried over once at the first load:** language, theme, the CLI panel state, the jobs filter, the Events live patterns, the selected Tasks project, the recent weather places, the Events refresh interval, the pinned reports and flow breakpoints, and the portal's theme are copied to their new `qd` key names and the old keys removed (`src/upgrade/copyStoredPreferences.ts`). Keys under `qodalis-console.*` do not change.
- **Version line:** the Console, the kit, the portal and every module are at 3.1.0, the version every Qodalis package carries from this release on; modules pin `@qodalis/console-kit` at exactly 3.1.0. The `@qodalis/cli*` dependencies are unchanged.
- **Documentation site** (console.qodalis.com): the new routes, paths, variables, package and repository names (`server-node`, `server-python`, `server-dotnet`), code samples with `createQdServer`, `QdBuilder`, `AddQd` and `UseQd` (the command model keeps `Cli`), and the theme key `qd-docs-theme`.
- **Check:** `scripts/check-names.mjs` (in CI) fails on `qcli`, `cli-server`, `Qodalis.Cli` and `qodalis_cli`, with a short allow-list.

## 3.0.0

- **Version line:** the version moves from 1.0.0-beta.49 to 3.0.0 to match Qodalis CLI 3. The Console, the kit, the portal and every module (`@qodalis/console-module-<name>`) share it, and modules pin `@qodalis/console-kit` at exactly 3.0.0. This is the first stable release; it is published as `latest`.
- **The terminal runs on Qodalis CLI 3.0:** the Terminal page and the CLI panel use the 3.0 packages (`@qodalis/cli`, `@qodalis/react-cli`, `@qodalis/cli-core`, `@qodalis/cli-users`, the language packs) and the new `@qodalis/cli-panel`. The terminal starts with the full preset (`@qodalis/cli-preset-full`), so a person keeps every command they had on CLI 2: `nano`, `htop`, `json`, `cal`, `convert`, `ping`, `ps` and the others, plus the `server` and `ssh` commands and the connection to this server. The commands are loaded when first used, so the first run of one can take a moment. A command from a package that is not installed answers with the package it belongs to, for example `pkg add datetime`.
- **Plugins:** a terminal plugin built for CLI 2 is refused with "was built for CLI 2" until its author releases a version for CLI 3.
- **Panel styles:** the collapsible panel's styles come from `@qodalis/cli-panel` through `@qodalis/react-cli/styles.css`.
- **System page:** Connections, Secrets and API tokens are tabs of the System page. The new Connections and vault pages need a server of version 3; with an older server the Secrets tab shows the page it had before.
- **Connections:** a list of the server's connections by kind (database, cache, message broker and others) with the default of each kind, what uses each one, a test, and a guided dialog to add or change one: pick the type, fill in its fields (grouped, with the advanced ones folded), test, save. A secret field is never shown again after saving, and it is asked for again when the address of a saved connection changes. The Data Explorer adds its sources with the same dialog.
- **Selectors in forms:** a setting that names a connection, a secret or another object of the server is a selector with the real choices (Default, None, or one by name), in plugin settings, flows, jobs and tasks. A yes or no setting is a switch or a checkbox.
- **Secrets vault:** folders in a tree, a list with search, filters and pages, and a panel per secret with its value (revealed on request and hidden again on any change), versions (reveal, restore, delete), who may use it, and its activity. A wizard creates text, login, key and value, JSON, certificate and file secrets; a generator makes values; a secret can expire, be rotated, and have a value per environment. Folders carry access rules (use, read, reveal, write, admin) for users, groups, plugins, flows and tokens, with a check of who may do what. Import and export (encrypted with a passphrase) and restore from a file, each with a preview.
- **Connected vaults:** "Connect a vault" mounts HashiCorp Vault, AWS Secrets Manager or Azure Key Vault under a folder, with a test, a refresh and the state of each mount.
- **Names:** the Console refuses the names the server refuses (the words of the API's routes, in any case) before sending them.
- **Navigation:** Back and Forward move through the vault (secret, folder, view, tab); lists keep their page in the address.

## 1.0.0-beta.49

- **Flows (`@qodalis/console-module-flows`):** a page for the flows plugin's automations (triggers, steps, runs). It has a list (name, triggers, origin, status, last run), a flow page (versions, runs, run detail with the graph, each step's trace, what a waiting run waits for, Run again with the same input, a note when the run's data is hidden, the last trigger error of the flow), a **visual builder** (drag steps from a palette, edges labelled by their port, undo and redo, minimap, auto layout, one undo step per deletion; Save, Publish and Run draft are off while there is nothing to do or the limits are out of range), a **code view** and import and export as YAML or JSON (the kit `CodeEditor` with problems and schema completion), **Debug** (a debug run of the draft, or of a code flow's published version, shown live on the canvas with breakpoints, a step panel with trace and mocks, Step, Continue, Stop and Resume, and the run's variables as they are now), **custom actions** (list, editor with a permissions field, test), the **sources** page with the faulty items of each definition source and their messages, and an **Overview** at `/x/flows/overview` (tiles, a chart with Started as bars behind Completed and Failed lines, the most active and failing flows, the flows waiting longest, the range in the URL, reload on flow events; the failing flows link to their failed runs). The builder follows what the flow needs: the steps' required permissions are added to the flow, secrets are offered only where a step allows them, a webhook's secret is a named reference and its address is offered only to people with `flows:edit`, the step `cache` option and the **Invalidate the cache** step (a run's step is marked **From cache**), actors, runners and lanes, **tasks for people** (forms that show their errors once filled in, claim, outcomes that keep their own edge), parameters when a flow or a job is started, and groups, tags, lanes and time zones chosen or added from lists. A refused run or retry (`permission_escalation`, `not_runner`, `limit_reached`, `forbidden`) is told in words where it was started. Needs attention lists the definition sources that have an error, for `flows:admin`. The texts are in the 11 languages.
- **Tasks (`@qodalis/console-module-tasks`, a new package):** the page of the tasks plugin: **My work** (what waits for the person, with approvals and mentions; rows stack on a phone), the **Board** (columns by status, memoized cards that wait while one is lifted, drag and drop with `@dnd-kit`), the **List** and the **Projects** with their settings, and a **task drawer** (fields, comments, history, references, mentions marked read once the task is opened, flows as project members and flow actors in comments and history). Choosers of people, labels and projects follow the project; a due date is a calendar day (whole-day words, shown as written, overdue by the status category). The menu entry carries a **badge** with the My work total, refreshed on task and flow task events. In the flows builder the tasks plugin's steps and trigger are fully usable (project, status, people and label pickers that follow the project, event checkboxes). The texts are in the 11 languages. It is published with the other modules, from `modules/tasks`.
- **Events page:** tabs **Overview** (rates, backlog, busiest types, system types behind **Show system types**, what needs attention, scheduled events), **Live** (chosen patterns, an event's detail with related events; stays mounted while another tab is open), **History**, **Catalog** (audiences, who reacts, **Publish a test event**, custom types; paged and searched), **Map** (publishers, types and subscribers; system ones carry a System badge) and **Queues** (the consumer groups with state, depth, limits and consumers; a group's page has Pause, Resume, Purge, and Replay all and Discard all of its dead letters behind typed confirmations, repeated while the server says more; they need `events:operate`). A page for each event type and each subscriber, **Deliver later** in the publish form, scheduled events with Cancel. The page reads `capabilities.sockets.events` and speaks the events socket's protocol v2 (subscriptions per pattern, sent again after a reconnect, lagged and ping/pong), v1 on an older server. Needs `events:read`.
- **System page: Cache, Configuration, Health and copies:** the **Cache** page is the Cache tab of **System** (stores and the store switch, tiles, namespaces and keys, Clear by namespace, by tag and everything behind confirmations, private entries whose value is not shown, local caches kept in this process with Clear for this copy; a server without the cache API shows no tab), `/cache` redirects. The Health tab sums up its entries (all healthy, some failing, some not checked yet), and **System lists every copy of the server** with its problems and CPU (a share of the machine when the cores are known), Health shows the other copies' failing entries and the Events Overview sums over the copies. System is the last item of the menu.
- **Polling:** a tick waits for the previous answer, the interval doubles after errors up to a minute, `useAsync.refresh` joins a request in flight and tells whether it succeeded; the events subscriptions of one tick go out as one frame (at most 16 patterns).
- **Kit: `menuBadge`:** with `widgets: ["menu"]` a module declares `menuBadge(context)` (a number; `null` or `0` shows nothing) and `menuBadgeEvents` (server event patterns that make the Console ask again); the sidebar and the phone menu show the count. Also new in the kit: `SchemaForm` (a form built from a JSON schema, in the 11 languages), an actors picker, a parameter list editor, a searchable time zone select, a select that can add a new value, `Tile` and `Panel`, an object setting with named members as a collapsed group of fields, and a `formatDate` that takes its formatter from a cache (one `Intl` formatter per time zone and locale: the Events Overview no longer freezes the page for seconds).
- **Texts:** a refusal worded "missing permission: x" (the Python users and admin plugins) shows as no access; the terminal shows the CLI's welcome banner once per browser; the package descriptions call the Console the web interface of a Qodalis server.
- **Kit `CodeEditor`: YAML, problems and schema completion:** `language: 'yaml'`; `errors` (`[{ line, column, message }]`) underlines the caller's problems with a gutter mark and a tooltip (any language, on while the prop is given); `schema` (a JSON Schema) completes YAML keys and values (`oneOf` branches chosen by a `const` key such as `type`); `revealLine` moves the cursor to a problem; Enter after `key:` opens an indented YAML block. The flows and jobs code views and the flow import use it. The testing `PlainCodeEditor` shows `errors`, `schema` and `revealLine` as `data-*`.
- **Configuration is a tab of the System page:** the Configuration page (its own menu entry) is now the **Configuration** tab of **System**, between Server and Health, like Cache before it: `/system/config` with its provider list, search, paging in the URL, storage note, plugin-provided editors, Save and the leave guard unchanged. The old address `/config` redirects (query string and hash kept, history entry replaced), and the links of plugin settings, "Open in Config", the weather and Docker modules' settings links and the plugin store's "Configure" go to `/system/config?provider=…&section=…` directly. The menu loses "Config"; the command palette still finds "Configuration" and opens the tab. The tab needs `config:read` like the page did: without it System shows no Configuration tab and its address goes to the Server tab (as Cache does without `cache:read`); System stays in the menu for everyone (Server and Health need only `admin:access`). `hiddenPages` still applies only to plugins' pages (`menu: false`); built-in pages and tabs are not hidden by it.
- **Module styles: the kit sets `data-qcli-ext` itself:** a module built with this kit puts the id its build put in the CSS (`define: { __QCLI_EXTENSION_IDS__ }`, one source with the Tailwind config) on the element it is mounted into and on its overlay root, so its styles no longer depend on the id the server registers it under.
- **Fix: a module's table columns, buttons and layouts no longer vanish once another module's stylesheet is loaded:** every module's stylesheet carries the same utilities under the same scope (`.qcli-extension .hidden`, `@media (min-width: 640px) { .qcli-extension .sm\:table-cell }`), so on the Flows list opened after the Overview (which loads several modules' stylesheets) a later module's `.hidden` beat the Flows `sm:table-cell` and only the Name column showed until a reload; the same happened to any responsive or state variant. The Console now marks every element it mounts a module into (page, Overview card, Config editor) with `data-qcli-ext="<extension id>"` next to the class, the kit's modals and menus carry the id of the module they belong to, and a module's Tailwind `important` is `extensionScope('<id>')`: `:is(.qcli-extension[data-qcli-ext="<id>"], .qcli-extension:not([data-qcli-ext], [data-qcli-overlays]))`, so its styles apply only inside its own mounts and, on a Console without the attribute, as before. All official modules share one config (`modules/tailwind.module.js`, the id from the package name or `qodalis.extensionIds`; users is also `account`), and `kit/example` uses `extensionScope`. A module built before this change keeps working on this Console, but is still affected by other modules loaded after it until it is rebuilt; a rebuilt module on an older Console behaves as before. Extension authors: set `important: extensionScope('<id>')` in the Tailwind config (kit README).

## 1.0.0-beta.48

- **The Data explorer page is a database workbench (#79; `@qodalis/console-module-data-explorer`, servers 1.0.0-beta.58):** one page for every kind of source (SQL, MongoDB, Redis, Elasticsearch, anything a plugin adds), driven by what each source says it can do in `GET /sources` (`kind`, `terms`, `capabilities`, `maxRows`, `masking`). The old page (a source list, a text area, a table) is replaced and the `?source=` link keeps working; against a server that sends none of those fields the page falls back to the schema list and the editor. It has:
  - **Source picker** with the language, dialect, read-only and export state of each source and a one-line access summary ("Connects as app_ro · reads some · no writes", in a warning tone for a superuser or when the account can change a read-only source) that links to the Access tab. A source with masking rules carries a badge ("Masked: strict", "Masked: results only" or "Masking off") whose tooltip says what the mode does and, for results only, that it is a convenience and not protection: an alias or an expression shows the real value. A server that does not send `masking` shows no badge.
  - **Object tree** (tables, collections, keys or indexes, named by the source's `terms`), paged and searched by the server (Redis by cursor), grouped by schema for PostgreSQL and SQL Server. Per object: open, query, count, describe, show in the diagram, copy the name, insert the name into the editor, from a "..." menu, a right click, Shift+F10 or the ContextMenu key.
  - **Tabs** (query, object, diagram and access; at most 20), kept per user and server across reloads and merged between two windows, renamed with a double click or F2, closed with the middle button (a tab with changed text asks first). A tab whose source is gone says so and can be closed or moved to another source.
  - **Editor** (CodeMirror 6, loaded on demand) with highlighting and completion for SQL (by dialect, from the schema), MongoDB, Redis and Elasticsearch requests; run the selection, everything or the statement under the cursor; Cancel ("Stop waiting" when the source can only stop the request); Explain as a plan tree; Format; templates. One SQL scanner (strings, quoted names, comments and `$tag$` bodies of each dialect) serves Format, Run statement and the parameters panel, so Format never changes a string, a quoted name or a comment, and a text with an unterminated string is left as it is or not run, with a notice.
  - **Parameters panel:** write `@name` (or `:name`, sent as `@name`) and the panel gets a row for it, as a **Form** (typed controls: Auto, Text, Number, Integer, Boolean, Date, Date and time, List, Null; remembered per tab), as **Raw** JSON (two-way, with the line and column of a mistake) or as a **Preview** of the statement and parameters exactly as sent. Run does not call the server while a value is missing and says which. A number a JavaScript number cannot hold (over 15 significant digits, or a whole number beyond 2^53) is sent as a string with `parameterTypes`, so the server binds it exactly. The server's `invalid_parameter` opens the panel at that field.
  - **Results:** one sub-tab per result set, messages, the plan and a chart (bar, line or donut); a filterable grid with sortable, resizable columns, column types, exact 64-bit integers and decimals, dates, bytes and JSON cells; a record panel; copy (a cell, a row, a page or all loaded rows as TSV, CSV, JSON or INSERT statements) and export (CSV, JSON, NDJSON from the server, with the row limit stated; the server runs the run's text again, so a read with side effects runs twice). Copy as CSV or TSV puts a single quote before a text that starts with `=`, `+`, `-`, `@`, a tab or a carriage return (the rule of the server's CSV export), and "Copy raw values" turns that off. A refusal (permission, rate limit, read-only, object not allowed, masked column, too long, timeout, cancelled) is explained in words, with a hint when a restriction of the source caused it.
  - **Writes ask first** on a writable source: the statements, what they touch and the rows they would change, then Run anyway. The page sends the `confirmationToken` of the question with the same source, text, parameters and `parameterTypes` (single use, valid 5 minutes); an expired token shows a new question, and a change to the text withdraws it. It sends `confirmed: true` only to a server that gives no token.
  - **Saved queries and History:** saved queries come from the server when it has a store (private or shared with `data:manage`; paged; open, rename, edit, delete, share; Save sends the version it read and asks on a newer one) or from this browser when it has none. History keeps the last 200 runs of each source with Open, Insert, Run again, Copy and Remove; a text over 20,000 characters is cut and marked (no Run again), and all history of a user and server is held to about 1,000,000 characters, oldest first. When the browser refuses a write the page says so, with a "Clear history (all sources)" action.
  - **Diagram tab** (capability `relations`, Alt+G): entity boxes with key fields first and PK, FK and UQ marks, crow's-foot lines on the exact field rows, automatic layout (no new dependency), pan, zoom, fit, minimap, draggable boxes (remembered per source and schema), search, schema filter, "Show fields" (All, Keys only, None), export as SVG and PNG, keyboard operation and a **List** view of the same relations. A truncated answer says "first 200 of N".
  - **Access tab** (capability `access`, Alt+A): the account, host, database and server, the badges Read, Write, DDL and Admin, the source's read-only setting against what the account may do, roles and raw grants in a read-only code view (only when the server sends them, that is with `data:manage`), and the privileges per object, paged and searched by the server.
  - **Keyboard and phones:** `?` lists the shortcuts (Mod+Enter run, Mod+Shift+Enter run the statement, Escape cancel, Mod+S save, Alt+N new tab, Alt+W close, Alt+Shift+1 to 9 go to a tab, Mod+Shift+F format, Alt+X explain, Alt+G diagram, Alt+A access). The Alt shortcuts are off while an editor has the focus because Option types characters on Mac layouts, and none takes a key the browsers keep, except Mod+S, which saves the query instead of the page. On a phone the page has three tabs (Objects, Query, Results).
  - **Links:** `source`, `tab`, `query` and `object` open a source, a tab, a text or an object from a link, and the list pages are in the URL. A link never runs a query: `query` opens the text in a new tab, and `source`, `tab` and `object` are dropped, with one notice, when the server does not have the source.
  - The page's texts are in the 11 languages (not reviewed by native speakers); a test checks every key, placeholder and plural form. It keeps its state under `qodalis-console.data-explorer.<name>.<server>.<userId>`, so the parameter values the old page remembered under `qodalis-console.data-explorer.parameters` are not carried over. The Console's token check lists the diagram export's stand-alone fallback colours.
- **Kit: a code editor and workbench building blocks (`@qodalis/console-kit`):** `CodeEditor` (languages `sql`, `mongo`, `redis`, `http`, `json` and `text`; `value`, `onChange`, `documentKey` for one undo history per document, `completions`, `dialect`, `sqlSchema`, `parameters`, `parameterMarks`, `onRun`, `onRunStatement`, `selection`, `insertRef`, `fill`, `readOnly`, `undoableValue`; find and replace; loaded on demand) with `PlainCodeEditor` in `@qodalis/console-kit/testing`, `Tabs`, `SplitPane`, `Tree`, `ContextMenu`, `SplitButton`, `SidePanel` (a panel on a wide screen, a modal on a phone), `DataGrid`, `ShortcutSheet`, and the helpers `useShortcuts`, `useStoredJson`, `useIsPhone`, `copyText` and `downloadBlob`. `DropdownMenu` takes `disabled`, `SearchBox` clears on Escape, and `SqlEditor` is a thin wrapper over `CodeEditor`: it is up to 70vh high (50vh before), has a full primary border and ring on focus, opens the editor's own search with Ctrl or Cmd+F, has the root class `qcli-code-editor` (next to `qcli-sql-editor`), and a value set from outside is an undo step for it as before (`undoableValue`). A page of your own that imports `SqlEditor` keeps its props. New dependency of the kit and the module: `@codemirror/search`.
- **Browser end-to-end tests:** `modules/data-explorer/e2e/` has 95 Playwright tests in 14 files (Chromium, one worker) that drive the real page against a live server with demo sources of the six kinds. They are not part of the unit tests or of CI; the folder's README has the variables, the sources they expect (the defaults are generic values for a local demo server) and how to run them. They write only `it_e2e_*` objects and remove them. They found layout defects in the new page that are fixed in it: the grid of an object tab did not fit its column widths, a search typed in the tree after another source was picked was lost, the results pane collapsed to no height in a window 700 px high, the first-run parameters hint ran out of the window on a phone, and the name and type controls of the parameter rows kept the widths of their content so the value fields did not line up.
- The Console's terminal uses the web CLI 2.15.0: the server's `data` command runs there, and commands called from code get their own scope.

## 1.0.0-beta.47

- **Docker: an Overview tab with charts, and a richer Overview card (#99):** the Docker page opens on a new **Overview** tab for the selected host: summary tiles (containers running, stopped, unhealthy and restarting, images, volumes, networks, Docker version, CPUs and memory of the host), CPU and memory over time (the whole host or the five busiest containers and the rest; 15 minutes, 1, 6 or 24 hours; a container's series opens it), the busiest containers now with a CPU trend and network and block I/O rates, disk usage with the reclaimable space and a link to the clean-up actions, containers by state and health and per compose stack, the container events of the last 24 hours per hour (a bar opens the events list from that hour on) and the containers with the most out-of-memory kills, deaths and restarts. It refreshes while the browser tab is visible. Needs servers 1.0.0-beta.56 (`GET /docker/stats/history`, `GET /docker/events/summary`, settings `statsIntervalSeconds` and `statsHistoryHours` of the docker plugin); with an older server, or the sampler turned off, the history and events panels say so and the rest works. Links without `?tab=` that name a container or a stack still open Containers or Stacks. The Console's Overview card for Docker shows running / total, the unhealthy and restarting counts and CPU and memory sparklines of the last hour, and "Needs attention" lists unhealthy containers and the ones killed for memory in the last 24 hours.
- **Kit `Chart`: caller-chosen colours and clicks:** `colorOf(key, index)` sets the colour of a series or donut slice (legend and tooltip follow), `onSelect({ seriesKey, category, index })` is called for a click or Enter/Space on a bar, slice, point or line (the legend keeps showing and hiding series; an arrow next to each entry selects it). Points less than a minute apart are labelled with seconds, and the last axis label ends at the chart's edge instead of running past it.
- **Fix: pinned table columns and sticky table headers were see-through in the dark theme:** the dark `surface` colour is translucent, so the text of a table scrolled sideways showed behind the pinned actions column (Docker, Content, Messaging, Reports lists) and behind the sticky headers of the Data explorer results and a chart's table view. The kit's Tailwind preset has a new utility, `bg-surface-solid` (the card colour painted over the page colour), used by every pinned cell and sticky header.

## 1.0.0-beta.46

- **Light and dark themes that pass WCAG AA, clearer form fields, a nicer sign-in page and a readable terminal (#98):** the light theme is a cool gray page with a lighter sidebar and near-white cards (no lavender wash), with darker heading, body, secondary and caption text and darker status colors that also read on their own tinted badges; the dark theme is a deeper navy page so cards, the sidebar and popovers read as layers, with clearer buttons, brighter secondary text and a softer red (the dark defaults no longer match the CLI panel's gray). Two new theme tokens, `field` and `fieldBorder` (`--qcli-field`, `--qcli-field-border`; servers 1.0.0-beta.55 accept them in the admin plugin's `theme`): text fields, selects, search boxes and the SQL editor are white with a 3:1 border on light instead of a borderless gray fill, and focus rings are full strength. The sign-in, link, no-access and "Sign in from a link?" pages share one shell: a backdrop of primary and accent glows with a faint grid, a raised card and a gradient submit button, all from the theme tokens (a host's colors apply); a disabled submit button stays readable. The Terminal page and the CLI panel use the system monospace font at 14px (xterm's default was Courier New at 20px), take their light colors from the theme tokens, show dimmed text in the secondary text color and lift any color a command prints to 4.5:1. `kit/src/theme/contrast.test.ts` checks every text, status, tag and field-border pair on every backdrop in both modes. Extensions built with the kit's Tailwind preset get `bg-field` and `border-field-border`; a host that overrides `surface` or `control` on light may want to set `field` and `fieldBorder` too.

## 1.0.0-beta.45

- **Safer `#token=` handoff, no sign-in for accounts without server access, no remount of a page cleaning its query:** a `#token=` link is stored silently only when it carries the `?handoff=<nonce>` the Console put in the URL it asked the sign-in to return to (random, single use, 10 minutes, forgotten by any load without a token, a failed sign-in or a back/forward-cache restore), or, on a full page load only, the referrer is the Console's own origin or the `SignInUrl` origin (this trusts every page of those origins); otherwise a full-page "Sign in from a link?" asks first (host applications: open the Console from your own origin without `noreferrer`, or the visitor confirms once). `/auth/me` with `"serverAccess": false` shows "This account cannot use this server's Console." with a Sign out button instead of the shell. A plugin page that navigates below its own path or cleans its query (`navigate(..., { replace: true })`) is no longer mounted again (a `mount()` extension that reads `ctx.path` once and does not use `onPathChange` is no longer remounted on sub-path changes). Texts in the 11 languages.
- **Sign in with GitHub, Google, … (Identity plugin, spec web-cli `docs/superpowers/specs/2026-12-23-identity-providers-design.md`):** when the server lists providers (`GET /api/v1/qcli/identity/providers`) the sign-in page shows one "Continue with <provider>" button per provider (with its icon), "New here? Continuing creates your account." when the server signs new people up, then "or sign in with a password" and the usual form; a server that turned the password form off shows a small "Sign in with a password instead" link. The person returns to the page they asked for. A failed sign-in (`identityError`) is explained above the buttons (what happened and what to do) and taken out of the address. The **Account** page gets a **Sign-in methods** card: password (set or not) and a row per provider with Link / Unlink (the last way to sign in cannot be unlinked), and "<Provider> linked" after a link; the **Users** page shows a user's linked accounts with Unlink. Older servers show nothing new. The kit exports `ProviderIcon`, `identityMessages` and the shared helpers (`identityStartHref`, `isSafeReturnTo`, `identityErrorKey`, …). Texts in the 11 languages.

## 1.0.0-beta.44

- **Reports: definition sources** (servers 1.0.0-beta.52): a report's badge says where it comes from ("From files", "From configuration", …) with the file, key or URL as tooltip; the list filters by source; seeded reports say "Seeded from …"; admins get "Reload source" on a report and a **Definition sources** tab listing every source with its kind, mode, report count, last load and error, each with Reload. Older servers show nothing new.
- **Reports: work handed to the worker** (servers 1.0.0-beta.52, cli-server-node#137): on a split host (an API without Chromium, a worker with reports-pdf) the export menus offer the worker's formats ("PDF · runs in the worker"); such an export shows "Preparing PDF… (in the worker)", follows the run and downloads the file when it is ready (several at once, paused while the page is hidden, a clear message on failure or timeout). **Run now** on a schedule shows "Queued: runs in the worker" and its outcome; queued and running runs have a badge and refresh until they end.

## 1.0.0-beta.43

- **Reports** (new module `@qodalis/console-module-reports`, group **Insights**; servers 1.0.0-beta.51, qodalis-console#96): the reports list, a viewer with parameters (date ranges with presets), stat, table, chart and text blocks, every export format (CSV, JSON, HTML, XLSX, PDF; SVG and PNG per chart), runs and schedules (cron with a time zone, delivery by hook or messaging), and the builder: datasets from the server's data providers in one grouped source picker, a visual query builder or a query editor as each source allows, code sources' declared parameters, preview, and pinned blocks on the Overview. Definitions from servers that still use the old dataset shape are converted on load.
- **Kit selects**: `Select` and `MultiSelect` look like the other inputs and gain search with highlighting, groups, chips, select all / none (Ctrl/Cmd+A, Ctrl/Cmd+Shift+A), creatable values (pasted lists split into chips), async search, a bottom sheet on phones and form fields (`SelectField`, `MultiSelectField`). Every select in the Console uses them.
- **Permissions are picked, never typed**: `PermissionSelect` / `PermissionMultiSelect` read the server's permission catalog (tokens, groups, a report's required permission); a stored value missing from the catalog shows as an unknown permission.
- **Picked, not typed**: report recipients, the audit user filter (users from the users plugin), article authors and tags.
- **Data explorer**: a parameters panel with a type per parameter (text, number, integer, boolean, date, date-time, list, null) and a fitting input, the query's `@names` pre-filled; the source's dialect shown. The SQL editor (with `@name` completion) moves into the kit.
- **CLI panel**: the web terminal is on every page (except the Terminal page) as a small tab at the bottom; it starts and connects only when first opened, and its state is remembered per browser.
- **Jobs**: a job holding its run slot (`activeRuns`, servers 1.0.0-beta.51) counts as running, also between retries (cli-server-dotnet#166).

## 1.0.0-beta.42

- **Overview**: an **App** card (name, version, built, started) and an **Outside services** card (each service's state, last OK, last failure with its error, failures in 24 hours) from servers 1.0.0-beta.49 (spec web-cli `docs/superpowers/specs/2026-12-17-server-health-design.md`); **Needs attention** also lists the server's own items (`/attention`: failing outside services, failing jobs, items from the host), refreshed every minute, without listing failing jobs twice. Older servers show neither. Texts in the 11 languages.
- Links in attention items open only Console pages and http(s) addresses.

## 1.0.0-beta.41

- **Content**: the source form edits the servers' new import options (1.0.0-beta.44, spec web-cli `docs/superpowers/specs/2026-12-16-content-import-options-design.md`): URL patterns to skip (one per line), maximum age in days, short name, colour, website and group (language variants of one publication), checked like the other fields with Save disabled while invalid. Sources and articles show the source's short name in its colour. Texts in the 11 languages.

## 1.0.0-beta.40

- **Pagination on every list**: users, sessions, groups, tokens, filesystem listings, data explorer tables and rows, database migrations, Docker containers, images, volumes, networks, stacks and events, jobs, job history and run log lines, audit, notifications, connected clients and commands page on the server (`page`, `size`, `{ items, total }`), with the page and size in the URL; bounded lists (plugin cards, updates, dependencies, config entries, Docker registries) use the same pager in the browser. Servers before 1.0.0-beta.43 answer without paging and get the same pager over the loaded rows (`pageOrSlice`).
- **Forms**: every form uses the kit form layer, and its Save stays disabled while the form is invalid, with the errors under the fields (sign-in, users, groups, passwords, tokens, jobs, filesystem, config, Plugin store, Docker, Content, Messaging). A server refusal naming a field shows under that field.
- **Search**: every search box is the kit `SearchBox` (debounced, Enter and clear apply at once) and searches on the server, so it covers every row, not only the loaded page.
- **Counts from the server** (servers 1.0.0-beta.43; older servers keep the counting in the browser): the Users cards from `GET /users/stats` and group member counts from `memberCount`; job status counts and the tag and group pickers from `GET /jobs/facets`; the Recent runs tab pages `GET /jobs/executions` (result filters as `runStatus`, job state as `jobState`, counts from `byStatus`) without loading the job list; the Audit chart, cards and top lists from `GET /audit/stats` over the whole range, chart columns split by kind. Audit CSV export pages through the whole filtered set (50,000-row cap). Jobs "Delete listed" acts on every matching run (5,000 cap, total confirmed first).
- **Command palette**: jobs and module entries are searched on the server with the typed text.
- **Kit**: `useForm`, rules, `FormField`, `SubmitButton`, `FormDialog`, `SearchBox`, `pageOrSlice`; `ConfirmDialog` takes `confirmDisabled`. docs/extensions.md describes them.
- Users: user and group names follow the servers' name rule.
- **Content and Messaging**: every list is paged on the server (`page`, `size` of 20, 50 or 100, `{ items, total }`) with a pager and the page and size kept in the URL (`?page=3&size=50`; the editor's revisions use `revpage` and `revsize`): articles, comments, sources, revisions, message log, templates, suppressions, capture inbox and providers. A changed filter starts from the first page; a page past the end moves back to the last one. Pickers that need every row (categories, sources, providers in failover order) load all pages of 100.
- **Kit**: `useQueryPaging` (page and size in the page's query), `useClampPage`, `fetchAllPages`, `API_PAGE_SIZES` and a `sizes` prop on `Pagination` (the plugin APIs refuse more than 100 rows).
- **Messaging**: a new module, `@qodalis/console-module-messaging` (page `/x/messaging`, group `system`, permission `messaging:read`), for the servers' messaging plugin (`/api/v1/qcli/messaging`, spec web-cli `docs/superpowers/specs/2026-12-14-messaging-plugin-design.md`). **Log**: filters in the URL, paged by the server, statistics tiles (messages, delivered, failed or bounced, waiting, held back, per provider) and live updates from the `messaging:status` event; a message opens with its status timeline, the content as sent (HTML in a sandboxed frame: no scripts, no remote content) and Retry for failed or Cancel for queued messages. **Templates** (`messaging:manage`): the list and an editor with a live preview from sample JSON data (`POST /templates/preview`), syntax errors with line and column, test send, Save and Reset to default. **Providers** (`messaging:admin`): per channel in failover order (move up and down), add, edit, test and delete; secrets are shown masked and sent only when typed. **Suppressions** (`messaging:admin`): search, add, remove. **Capture inbox**: the messages the capture provider kept, HTML in the same sandboxed frame. Texts in the 11 languages; usable at phone width.
- **Content**: a new module, `@qodalis/console-module-content` (page `/x/content`, group `content`, permission `content:read`), for the servers' content plugin (`/api/v1/qcli/content`, spec web-cli `docs/superpowers/specs/2026-12-14-content-plugin-design.md`). **Articles**: filters in the URL (status, kind, language, category, tag, source, search, sort), paged by the server, bulk publish, hide, archive, back to draft and delete by permission. **Editor**: every field (title, slug, kind, excerpt, markdown body beside its preview, cover, language, authors, categories as a tree, tags, taxonomies, SEO fields, comments mode, status with a publish time), saving with the revision it started from (a 409 offers Reload or Keep my edits, a taken slug marks the slug), the revision list with View and Restore, Delete. **Sources**: add, edit, enable, delete and Fetch now with its result and last error. **Comments**: the moderation queue (reported ones first) with bulk and per-comment approve, spam, delete and back to pending. **Settings**: the moderation settings. Texts in the 11 languages; usable at phone width.
- **Jobs**: a filter matching more than 50 jobs no longer fails with "414 Request-URI Too Large" (the run statistics are counted from the loaded runs; a filter matching every job asks for all; servers that announce `jobs.filters` in `/capabilities` get `search`, `status`, `tag` and `group` instead of job ids, for the statistics and the run list, whatever the number of jobs), and a failed statistics request has its own message instead of "Could not load runs".

## 1.0.0-beta.39

- **Overview**: the stat cards sit in a grid of at most four per row (two below 640 px, three from 640 px, four from 1280 px), skeletons included. Every card opens its page: Uptime the logs, Commands the commands, WS clients the events, and a module's card its page plus the card's `path`. Enter opens a focused card, Ctrl/Cmd+click and middle-click open a new tab, and clicks on buttons, links and inputs inside a card stay the card's own. Built-in cards whose page the user may not open are not clickable. Server information has a Plugins link.
- **Plugin details**: the plugin's settings are on its page, the Config page's editor limited to the plugin's providers (save per section, diff, version conflicts, live refresh), with an "Open in Config" link; leaving with unsaved edits asks first. A "Show in the left menu" switch per Console page writes the `console` config provider's `navigation.hiddenPages` (needs `config:write`, and servers 1.0.0-beta.42 or later, which have the provider); hidden pages leave the sidebar and drawer, and stay in the command palette, on the Plugins page and at their address. The menu follows `config:changed` without a reload.
- **Kit**: `ConsoleExtensionInfo.menu` (`false`: not in the menu) and `OverviewCard.path` (where a click on the card goes, below the module's page). docs/extensions.md describes both.
- Weather: the condition icons cover every WMO condition text the servers send (with a test for each).
- Internal: `ConfigEditor` (providers filter, `page` and `embedded` layouts) is the Config page's body.

## 1.0.0-beta.38

- **Docker**: actions follow the state (a running stack or container offers Stop and Restart, not Start) and are on every list row, with a ⋯ menu for the rest, not only on the detail page; the actions column stays visible on the right. Containers have bulk start, stop, restart and remove.
- **Docker registries**: a Registries tab adds, edits, tests and removes the credentials the server uses to pull from private registries (servers 1.0.0-beta.41). Passwords are never shown again.
- **Docker stacks**: Edit stack from a stack and from its containers, a Logs tab, and a "Not managed" badge with a warning for stacks started outside the server's compose folders. Images have Run and Pull; volumes show the containers using them; networks connect and disconnect containers.
- Kit: disabled buttons and menu items are muted, items take a `title`, and DataTable takes `headerContent`.

## 1.0.0-beta.37

- **Docker**: the Containers tab creates, edits and duplicates containers. A container form (General, Ports, Environment, Volumes, Network and the other run options) has a JSON view of the same spec. Saving an edit recreates the container under the same name and keeps its volumes, while memory, CPU, PIDs and the restart policy update without a restart; a duplicate takes a new name and checks the published ports. Needs the Docker admin permission.
- The Console's terminal uses the web CLI 2.12.1: plugins installed with `pkg` that extend `server` (such as server-jobs) keep their sub-commands after a reload.

## 1.0.0-beta.36

- **New module `@qodalis/console-module-docker`**: a Docker page for servers with the Docker plugin (cli-server-node#90, cli-server-python#95, cli-server-dotnet#115). Tabs for Containers (search, show stopped, CPU and memory from the engine's stats refreshed every 5 s; start, stop, restart, pause, kill and remove with a confirm), a container's detail (summary with ports, mounts, networks and masked environment; logs with tail, follow, wrap and copy; CPU and memory charts; a one-off command; an interactive terminal), Stacks (state, containers, the compose file; start, stop, restart, pull, down; with the compose CLI on the server also New stack, Edit, Deploy with a "pull images" switch, Down with a "remove volumes" switch and Delete file, with a YAML editor, compose's refusal of a file shown under it, the deploy's output followed live, stacks that are down listed, and a banner with the server's reason when compose is not available), Images (pull with the operation's progress from `docker:operation` events, remove, prune), Volumes and Networks (create, remove, prune), and System (engine, disk usage with reclaimable sizes, recent events). A host picker for servers with several Docker hosts, and the server's text with a retry for an unreachable one. Actions the viewer lacks the permission for (`docker:manage`, `docker:exec`, `docker:admin`) and every change in read-only mode are not shown; protected containers show no actions. A card on the Overview shows running / total containers and the unhealthy ones. In the 11 languages.
- **Kit**: `useOpenSocket()` / `openSocket(context, path, params)` open a WebSocket to a server path with the Console's session: a single-use ticket is asked first (`POST /api/v1/qcli/sessions/ws-ticket`) and sent as `?ticket=`, none on a server without tickets; `SocketTicketError` when it cannot be had. `@qodalis/console-kit/testing` gets `FakeSocket` (`fakeConsole(...).state.sockets`), `fakeConsole(...).emit(event)` to play server events, and the `confirm` and `socketError` options.
- The Console's terminal uses the web CLI 2.12.0: the Terminal page can open interactive sessions such as `docker exec` (the Docker page's container terminal and the `docker exec` command).

## 1.0.0-beta.35

- **New module `@qodalis/console-module-weather`**: a Weather page for servers with the weather plugin (server packages 1.0.0-beta.38): current conditions and a 3-day forecast for a place (empty: the server's default location), recent places, a link to the default-location setting, and a card on the Overview. In the 11 languages.
- The Console's terminal uses the web CLI 2.11.0: server commands show typed tables, rich blocks, questions and follow-up actions (output v2).

## 1.0.0-beta.34

- The marketplace is now called the **plugin store** in every text, in the 11 languages: the Plugins page's tab and the plugin cards' badge say "Store", messages say "the plugin store", and the kit's link to a server plugin says "Open it in the plugin store". URL paths (`/marketplace/...`, `?tab=marketplace`), permissions, settings, config providers and the kit's API (`serverPluginMarketplaceHref`) keep their names.
- The packages are no longer published under their names from before the rename (`@qodalis/cli-server-dashboard`, `@qodalis/cli-server-dashboard-kit`, `@qodalis/cli-dashboard-module-<id>`): 1.0.0-beta.33 is their last version, and they are deprecated on npm.

## 1.0.0-beta.33

- **Renamed to Qodalis Console** (cli-server-dashboard#81). The servers' admin UI is "Qodalis Console" ("the Console"); "Qodalis CLI" stays the web terminal. Nothing that works today breaks: old servers, old extensions, stored grants and installed plugins keep working with the new Console, and the old Console keeps working with new servers.
  - **What you see**: the page title, the sign-in screen and the header say Qodalis Console (a server's branding still replaces it); every message that named the product says the Console, in the 11 languages ("Console plugins", "Console pages", the Console's version on the Overview).
  - **Packages**: `@qodalis/cli-server-dashboard` is now `@qodalis/console`, `@qodalis/cli-server-dashboard-kit` is `@qodalis/console-kit`, and `@qodalis/cli-dashboard-module-<id>` is `@qodalis/console-module-<id>` (the portal stays `@qodalis/cli-server-portal`). Each release is also published under the old names (`scripts/publish-legacy.mjs`, run by `publish.yml`) until the servers install the new ones; then the old names are deprecated. The repository becomes `qodalis-solutions/qodalis-console` (GitHub redirects the old URL). URLs do not change: `/qcli/admin`, `/qcli/admin/x/...`, `/qcli/modules/<id>/...`.
  - **Kit**: `useConsole`, `fakeConsole`, `ConsoleExtension`, `ConsoleExtensionContext`, `ConsoleExtensionInfo`, `ConsoleExtensionConfig`, `ConsoleMount`, `ConsoleOverview`, `ConsoleTheme`, `ConsolePluginConfig`, `ConsolePluginConfigEntry`, `ConsolePluginConfigType`, `ConsolePluginConfigValue`; the extension context has `consoleVersion`. The old names (`useDashboard`, `fakeDashboard`, `Dashboard*`) stay as deprecated aliases and the context keeps `dashboardVersion` with the same value, so bundles built with the old kit keep working.
  - **Compatibility with servers before and after the rename**: the Console calls `/api/v1/qcli/console/extensions` and `/api/v1/qcli/console/marketplace/...` and falls back to the `/api/v1/qcli/dashboard/...` paths on a 404, remembering the answer for the session; `console:install` or `dashboard:install` (and their wildcards) allow installing; `console:extensions-changed` and `dashboard:extensions-changed` both refresh the pages, once when a server sends both; the config provider is matched as `console-plugins` or `dashboard-plugins` (also `?provider=` of the Config page); the kinds `console` and `dashboard` both mean Console plugins (updates, `?kind=` of the Marketplace tab; the marketplace site link keeps `kind=dashboard`); `consoleApi` and `consolePlugins` are read before `dashboardApi` and `dashboardPlugins`; an official module is the same module under `@qodalis/console-module-<id>` and `@qodalis/cli-dashboard-module-<id>`.
  - **For plugin authors**: depend on `@qodalis/console-kit` and change the imports; rename `useDashboard` to `useConsole`, `fakeDashboard` to `fakeConsole`, `Dashboard*` types to `Console*`, `context.dashboardVersion` to `context.consoleVersion`; in a marketplace plugin's package.json use `"kind": "console"`, the keyword `qodalis-console-plugin` and `qodalis.consoleApi` (the old forms stay accepted). Nothing has to change for a plugin to keep working. See "Moving from @qodalis/cli-server-dashboard-kit" in kit/README.md and "Names before the rename" in docs/extensions.md.

- **Plugin dependencies** (cli-server-dashboard#82; needs servers with plugin dependencies, older ones behave as before):
  - **Plugins → Dependencies**: which plugin needs which, as a layered graph (dependencies on the left, the plugins that need them on the right, coloured by load status: loaded, waiting, failed or missing; required, optional and capability lines told apart) and as a list with each dependency's range and status. A plugin opens on click, Enter or Space; a missing one opens the marketplace searching it. The drawing scrolls sideways inside its card on phones. "No plugin declares dependencies" when none do; a server without dependencies is asked to update. Reads `GET /api/v1/qcli/plugins/dependencies`.
  - **A plugin's page** lists its **Dependencies** (requires, optional, capabilities, each with its range and status: OK, Missing, Incompatible with the version found, Not loaded, Cycle, Invalid; linked to the plugin's page or the marketplace) and **Required by**. A plugin that waits for others shows **Needs other plugins** (badge and notice, like Needs configuration, also on the Installed tab's cards) with what is missing, and **Install missing** when the marketplace has them.
  - **Install, update and remove ask with the server's plan** (`GET /server/marketplace/plan`): what is installed or updated with the plugin, what is already here, the capabilities and optional plugins. Conflicts are explained and disable Install; a remove whose plugin others require (or an update their ranges refuse) lists them and offers only **Remove anyway** / **Update anyway** (`force`). Installs send `dependencies: true` and name what came with it. A 409 `dependency-conflict`, `has-dependents` or `breaks-dependents` is explained.
  - **Marketplace details** show **Requires**, **Optional** and **Provides** of the chosen version.
  - In 11 languages, light and dark.
- **The navigation shows only the pages you may open.** A user without `config:read` saw Config in the sidebar and, opening it, "Could not load the configuration — permission denied: config:read". The dashboard's own pages now carry the permission the servers require for their data beyond `admin:access` (Terminal `commands:execute`, Logs `logs:read`, Config `config:read`; Overview, Commands, Plugins and Events need none), and the sidebar, the phone drawer and the search palette (also its "Search logs" entry) leave out those the user lacks, as they already did for plugins' pages. The Overview reads the latest errors only with `logs:read`. Servers without sessions (no users plugin) keep every page. Gated pages appear once the session is read.
- **"You don't have access to this page" instead of a load failure.** A page whose API answers 403 (a direct link) shows a calm no-access notice naming the missing permission ("It needs the permission config:read. Ask an administrator to grant it.") rather than a red error with the raw refusal. Built into the kit's `ErrorState`, so every page and plugin module gets it: a refusal is a 403 status, `forbidden: missing permission …` (Node, Python) or `permission denied: …` (.NET). A compact `ErrorState` (a failed save) keeps its title with "Missing permission: config:write". New kit exports: `NoAccessState` and `accessDenied(error)`. In 11 languages.

## 1.0.0-beta.32

- **A link to the marketplace site.** Plugins → Marketplace shows **Browse plugins.qodalis.com ↗** next to the Dashboard/Server switch: the server's marketplace (its `marketplaceUrl`, so a private one too) listing the chosen kind, in a new tab. In 11 languages.
- **Plugin readmes are rendered.** The details dialogs (dashboard and server plugins in the Marketplace tab) showed the first 1,200 characters of a readme as raw markdown text. They now render it (`components/Readme`: react-markdown with GFM tables and task lists) in full, in a scrolling box: raw HTML is skipped, links open in a new tab (http(s) only; relative ones become text), and images become links with their alt text, since the dashboard's CSP loads no images from other hosts. A platform's readme in another format (`readmeFormat` other than `markdown`), and a description standing in for a missing readme, stay plain text.
- **Notifications.** A bell in the header (the sidebar next to Search, the top bar on phones) with the unread count (99+ above 99); its dropdown lists the latest notifications (opening one marks it read and follows its link), Mark all read and View all notifications. The **Notifications** page (`/notifications`) lists them all with Unread and severity filters (kept in the URL), Open, Mark read, Dismiss and, with `notifications:manage`, Clear for everyone. Live over the events socket (`notification:changed`, its `unreadCount` applied at once). Hidden on servers without notifications. Needs the servers' `/api/v1/qcli/notifications` (Node first; contract in cli-server-node's `docs/notifications-spec.md`).
- **Plugins → Updates**, with the number of updates on the tab: dashboard and server plugins installed from the marketplace with a newer version (Update, and Update all with one confirmation and the restart notice), plugins added in code with what to change and the install command per platform (Copy), the server's running and newest version, Check now and Last checked. "Everything is up to date" when nothing is newer. Reads `GET /api/v1/qcli/updates` (`updates:read` or `plugins:install`).
- The Plugins tabs scroll sideways on narrow screens; Left and Right arrows move both ways.
- All in 11 languages, light and dark.
- **The Data explorer page without a source says how to add one.** With the data-explorer server plugin installed and no source plugin, the page said only "There are no data sources you may use on this server."; it now says sources come from source plugins (PostgreSQL, MySQL, SQL Server, MongoDB, Redis, Elasticsearch, SQL) to install, configure and restart for, with **Find a source plugin** opening the marketplace's server plugins. (The servers serve the data explorer's API once its plugin is loaded, also without a source: before, the page said the plugin was not installed.)

## 1.0.0-beta.31

- **A failed install, update or remove shows the server's message.** Installing a plugin into a server whose plugins folder could not be written showed nothing: the install dialog closed and the failure appeared above the list, out of view when the plugin's card was further down. A failed install or update now keeps its dialog open with the server's message (Install or Update again, or Cancel); a failed remove (and every server plugin failure, whose confirmation closes first) is shown on the page and brought into view. Both Marketplace tabs and the Installed tab. An answer without a readable message (no body, a proxy's HTML page, JSON without a message) says "The server answered 500" with the status text, also over HTTP/2, which sends none (`ApiError.body`, `ApiError.statusText`).
- **"No settings." instead of nothing** on an installed marketplace plugin without settings (the data explorer), and on a plugin's details page when none of the settings are its own. A marketplace plugin whose installed version declares settings shows **Configure** (it was "Settings") from the server's `hasConfig`, also before its section is listed; a plugin added in code that has settings (`settings` of `/plugins/installed`) shows Configure on its card, and its details page links its settings provider.

- **Error texts never show an HTML page.** A dashboard plugin whose API route did not exist showed Express's raw 404 page ("Could not load the data <!DOCTYPE html>…"). The kit's `errorText` (and so `ErrorState`), `createApi`, the dashboard's API client and the modules' own clients read a JSON `{ error }` as its message and an HTML error page as its `<pre>`, `<h1>` or `<title>` text, else `HTTP 404 Not Found` (`responseErrorText`, `htmlErrorText`, `httpStatusText`, `isHtml`).
- **A page whose server plugin is missing says so.** `defineExtension(App, { serverPlugin: { id, title, packages, api, codeOnly? } })`: when the page's route is answered 404 without a JSON `{ error }`, the page is replaced by "This page needs the server plugin …, which is not installed on this server" with **Open it in the marketplace** (Plugins → Marketplace → Server plugins searching it, `&q=`) and the packages to add in code. Every official module (audit, data explorer, databases, filesystem, jobs, tokens, users) declares its server plugin, and the same packages in its package.json (`qodalis.serverPackages`, read by the marketplace).
- **Installing a dashboard plugin whose server plugin is missing**: the dialog says so (the marketplace item's `requires`) and, when this server installs server plugins from the marketplace and you may, offers **Also install the server plugin** (checked; it runs after a restart). Otherwise it lists the packages to add in the server's code. The page alone can still be installed.

## 1.0.0-beta.30

- **The dashboard's version on the Overview**: Server information shows it next to the server's version.

## 1.0.0-beta.29

- The marketplace's search box and filter chips sit in one toolbar row with a gap, wrapping on narrow screens.
- **Plugins added in code show as installed on the Marketplace tab** (they showed Install). Dashboard and server plugin
  cards, and their details dialogs, read the servers' `installed: { version, source: 'code' | 'marketplace' }`: a
  plugin the host adds in code gets an "Added in code · v1.2.0" badge, no Install, Update or Remove, and "Newer version
  v1.3.0 in the marketplace; update it in code" when there is one (no "Needs setup in code" note either). Marketplace
  installs keep Update and Remove; a server sending `{ version }` alone is read as a marketplace install. The module
  builds start with `/*! <package> <version> */`, which the servers read to show an embedded module's version.
- **Marketplace cards' spacing**: the version chip and the verified badge no longer touch the title and the publisher;
  title, publisher and badge rows keep a gap and wrap on narrow cards (Installed tab too), platform badges aligned.
- **Marketplace filters.** Server plugins: platform chips "This server (Node)" (the default: plugins with a package for
  this server), "All platforms", Node, Python and .NET, kept in the URL (`&platform=python`); a plugin shown for
  another platform says it cannot be installed here, has no Install, Update or Remove, and its details open on that
  platform's tab. Both tabs: All / Installed / Not installed (`&installed=yes|no`). Filtered on the page the server
  sends: the servers ask the marketplace for their own platform only and do not pass `platform` on, so plugins
  without a package for the server's platform are not listed yet.
- **Platforms in a server plugin's details**: Node, Python and .NET tabs (those without a package disabled and marked,
  this server's marked and chosen by default, with a note saying whether it is the package this server installs);
  the versions, the install command and the readme follow the tab: the platform's `platforms.<p>.readme`, else the
  plugin's readme, else its description.
- **Qodalis CLI 2.9.0** on the Terminal page: `pkg add` works under the dashboard's Content-Security-Policy.
- **Skeletons while loading.** Every page that waits on the server shows the shape of what is coming: tables, cards,
  charts, the Logs list on every filter change, the Jobs page's Last runs, plugin details. Routes load lazily (the
  initial bundle went from 2.6 MB to about 500 kB), and a page or widget that fails shows its error with a retry
  instead of an empty space.
- **Config page on the servers' config providers** (#61). Every provider and section with typed inputs (string,
  number, boolean, lists, enums, secrets, JSON, durations, URLs), validation from the server, per-key errors,
  version conflicts, and reset to default. It shows where each provider stores its values (memory, file, database,
  Redis, appsettings), whether a change needs a restart, the origin of each value (set in code, saved, or the default)
  and which settings are required.
- **Marketplace.** The Plugins page has a Marketplace tab with Dashboard plugins and Server plugins
  (`?tab=marketplace&kind=server`):
  - **Dashboard plugins:** install, update, remove and their settings, with validation and defaults.
  - **Server plugins:** Node, Python and .NET badges with this server's platform highlighted; "not available",
    "incompatible" and "needs setup in code" states; a confirmation naming the publisher and package; a details
    dialog with versions and install commands per platform.
  - **Installed tab:** a Marketplace badge, the load status, and a failed plugin's error. A plugin that needs
    configuration shows the missing settings and a Configure button, which also opens right after such an install.
- **Restart required.** A banner, updated live, when settings or plugins need a restart, with a Restart server button
  for those allowed (`server:restart`).
- **More pages and details:**
  - Stat cards on Users, Databases and Audit.
  - Status filters on Jobs.
  - Clicking an error in Needs attention opens Logs at that entry with its filters.
  - Plugin cards open a details page.
  - A Permissions column on Commands.
  - Machine memory (used of installed) on the Overview.
  - Long lists (groups, permissions) show the first few and "+N more" in a dialog (kit `ChipList`).
- **Themes:** Device, Light and Dark, with the terminal following the dashboard's scheme.
- **Kit:** `Skeleton` family, `Spinner`, `EmptyState`, `ErrorState`, `ChipList`, the theme switcher and
  `useExtensionConfig`.
- **Content-Security-Policy.** The built dashboard's `index.html` carries a strict policy (`<meta http-equiv>`,
  production builds only): requests, scripts, images and forms stay on the server's origin, except a few read-only
  package hosts the embedded terminal's `pkg add` needs (plugins.qodalis.com, registry.npmjs.org, unpkg.com,
  cdn.jsdelivr.net); `'wasm-unsafe-eval'` for the terminal and `blob:` for the package `pkg add` verified, no
  `'unsafe-eval'` and no inline scripts. A plugin's page, which runs with the
  signed-in admin's token, can no longer send it or any data anywhere it could be read back. Images from other origins
  (a branding icon given as an external URL) now fall back to the default icon.
- **Dashboard modules build to exactly `extension.js` and `extension.css`** (lazy imports bundled in, such as the data
  explorer's SQL editor): the marketplace records and the servers install only these two files, so a module installed
  from the marketplace failed to load its chunks. The kit README tells extension authors to do the same.
- **Installing a dashboard plugin (`dashboard:install`) amounts to full admin**: its code runs with the signed-in
  admin's session; install only from publishers you trust (README, Security).

## 1.0.0-beta.28

- **Plugin pages no longer change the dashboard's layout.** The modules' stylesheets (loaded on the Overview for their
  cards) carried their own copies of utility classes, which overrode the dashboard's responsive grids on every page:
  Server resources, Events and other pages showed one column instead of several. A module's classes now apply only
  inside the elements it is mounted into (`important: '.qcli-extension'`, the kit's `EXTENSION_SCOPE`), and the kit's
  modals, menus, selects and tooltips of an extension render inside that scope. Extensions built with the kit set the
  same option in their Tailwind config (kit README).

## 1.0.0-beta.27

- **Qodalis CLI 2.8.0** on the Terminal page.

- **Users page and Account page** (`@qodalis/cli-dashboard-module-users`, `modules/users`, new; servers 1.0.0-beta.30
  register it with their users plugin). Users (`users:read`): search, create (with a first password, temporary by
  default), edit name, email, groups and disabled, set someone's password, delete; groups with their permissions
  (the server's catalog as checkboxes, wildcards typed) and members; signed-in sessions (`sessions:read`) with sign
  out. Account, for every signed-in user, in the account menu: profile (email editable), password change, and what
  they may do. Where the host application signs users in or manages them (e.g. RateBell), the pages only show:
  no password forms, no edits. Texts in the 11 languages.
- **Account menu: plugins' pages.** Extensions in the new group `account` are listed in the account menu (above
  Sign out) and the command palette instead of the sidebar.
- **A password that must be changed first.** Signing in with a password an administrator set (or the default one)
  now asks for a new one before the dashboard opens; until now every request answered 403.
- **Extensions: a session that cannot be read holds no permission**; only a server without sessions (one admin
  account) holds every one.

- **Plugins' pages moved out of the dashboard.** Jobs, Audit, Filesystem, Data explorer and API tokens are dashboard
  modules now (`modules/<name>`, npm `@qodalis/cli-dashboard-module-<name>`), embedded and registered by the server
  plugin that owns the API (jobs, audit, users; the server core for filesystem and data explorer, servers
  1.0.0-beta.30). The dashboard core keeps Overview, Commands, Plugins, Terminal, Events, Logs and Config, and shows
  a plugin's page only when its server registers it, so feature detection (`FeatureGate`) is gone. The old addresses
  (`/jobs/…`, `/audit`, `/filesystem`, `/data-explorer`, `/tokens`) redirect to `/x/<id>/…`, keeping the path, the
  query and the hash. Navigation sorts by section, then `order`, then the dashboard's own pages first.
- **Modules on the Overview and in the command palette.** An extension registered with `widgets: ["overview"]` adds
  cards to the Overview (`stat` in the top row, `half` and `full` panels) and items to Needs attention (asked again
  every minute); with `widgets: ["palette"]` it adds entries to the command palette under its title, and `search`
  adds a "Search <title> for …" entry. Jobs contributes its counts, run chart and failing jobs; Databases its size and
  pending or failed migrations. `defineExtension(App, { overview: { cards, attention }, palette })`; see
  [docs/extensions.md](docs/extensions.md).
- **Kit: more for extensions.** `useAsync`, `usePaging`, `useStoredState`, `useQueryParams`, `useLiveReload`,
  `ExtensionLink`/`useExtensionHref`, `formatBytes`, `shortDuration`, `tagStyle`; test helpers at
  `@qodalis/cli-server-dashboard-kit/testing` (`fakeDashboard`, `mountExtension`, `FakeServer`). `context.fetch` and
  `api.get` take `quiet`: a 401 there does not sign the user out.
- **Modules build minified** (Vite app build, chunks next to `extension.js`): the databases module went from 334 KB
  to 243 KB.
- **Databases page** (`@qodalis/cli-dashboard-module-databases`, `modules/databases`, new): the servers' databases
  plugins (1.0.0-beta.30) embed it as a dashboard extension (group Data, permission `databases:read`). The databases
  with their size, applied, pending and problem counts and last run. A database's overview: size (data, indexes,
  log), connections, transactions and queries per second sampled every 10 seconds while open (chart of the last 10
  minutes), cache hit ratio, version, uptime and the largest tables. Its migrations by status (applied, pending,
  changed, missing, failed) with when, who and how long; Apply pending, Migrate to here, Roll back to here and Roll
  back everything (`databases:migrate`), each confirmed with the SQL it runs (dry run) and a force option while
  migrations changed or are missing; the run history with trigger, who, duration, what it applied and the error. Live
  on the `databases:migration-run` event. Its own texts in the 11 languages.
- **Kit: charts.** `LineChart`, `ColumnChart`, `ChartCard`, `ChartLegend` and their helpers moved from the dashboard
  into the kit, for extensions; `ConfirmDialog` takes a `size`.
- **Sidebar: the navigation scrolls on its own**, the account and language block stays at the bottom (also in the
  mobile drawer).
- **Extensions: server events.** The context gains `onServerEvent(pattern, listener)` (the dashboard's events
  socket), and the kit `useServerEvents(patterns, reload)`.
- **Romanian.** The dashboard, the kit's components and the embedded terminal speak Romanian (Română): 11 languages.
- **Dashboard extensions: pages that plugins add.** The dashboard reads the server's list
  (`GET /api/v1/qcli/dashboard/extensions`, servers 1.0.0-beta.30) and shows each page in its navigation, the drawer
  and the command palette, in its section and with its title in the reader's language, for users holding its
  permission. At `/x/<id>` it loads the plugin's ES module and mounts it with the dashboard's context (session,
  permissions, theme, language, routing, notices, confirm dialog); a page that fails to load shows an error panel
  with Retry. Servers without the endpoint have no extensions. Contract: [docs/extensions.md](docs/extensions.md).
- **New package `@qodalis/cli-server-dashboard-kit`** (folder `kit/`, an npm workspace): the dashboard's components,
  their texts in the eleven languages, the theme tokens, a Tailwind preset and `defineExtension`/`useDashboard`/`useApi`
  to build extensions. The dashboard itself now uses its components from the kit. See [kit/README.md](kit/README.md).

## 1.0.0-beta.26

- **Tokens: requests today.** When the server counts API usage (its public-api plugin, servers 1.0.0-beta.29), the
  tokens table shows a Requests today column; the cell's tooltip gives the last 30 days. Tokens without a count show
  "–"; servers that do not count show no column. Translated in the ten languages.
- **New package `@qodalis/cli-server-portal`** (folder `portal/`, an npm workspace of this repository): the developer
  portal the servers' portal plugin serves, markdown guides from the docs plugin and an API reference from the
  public-api plugin's OpenAPI document, with code samples in seven languages and "try it". It shares the dashboard's
  theme tokens and components. See [portal/README.md](portal/README.md).

## 1.0.0-beta.25

- **Tokens: pick a new token's permissions.** New token offers "Everything I can do" (unscoped, as before) or
  "Selected": checkboxes from the server's list (`GET /api/v1/qcli/permissions`), grouped as the server groups them,
  each with its description, plus an "Other permissions" field for entries not in the list (a command's own
  permission). Picking and typing create the same token. Servers before 1.0.0-beta.29 have no list: the dialog says
  so and keeps the typed field.
- **Permission chips with descriptions.** In the tokens table each permission shows its description as a tooltip
  when the server lists it.
- **Host tokens marked.** Tokens the host application created for its own API (`audience: "host"`, servers
  1.0.0-beta.29) show a Host badge.

## 1.0.0-beta.24

- **Jobs: history retention.** The job page has a History retention card (the job's limits: global, overridden for
  the job, keeps all runs, or kept forever) and the jobs page a bar with the `jobs:prune-history` job's last run and
  how many runs it deleted. Needs servers 1.0.0-beta.28 (`historyRetention`); hidden on older servers.
- **Jobs page for many jobs.** Collapsible filters with the number set, Jobs and Recent runs tabs (`?tab=runs`), and
  paged lists with a rows-per-page picker (recent runs paged by the server).
- **Job tags in colour.** Each tag gets one of ten colours from its name, readable in both schemes, in the table, the
  filter and the job page.
- **Run controls as one button group** (Trigger, Pause/Resume, Stop, Cancel) in the jobs table and the job header.
- **Last-runs bars:** a tooltip with the run's status, duration, error, values and last log lines (loaded on demand),
  and a click opens the run (`/jobs/:id?run=<execId>`). Uses the run `id` that servers 1.0.0-beta.28 send in
  `/jobs/stats`, else finds the run by its start time.
- **Phones and tablets:** below 1024px a top bar and an accessible navigation drawer replace the sidebar; text fields
  are 44px tall on phones.
- **Filesystem:** uploading into a folder works (the upload sends the file's full path).
- **Sign-in:** `root`, the default account, as the username placeholder.

- **Shared dropdowns, menus and dialogs.** Every dropdown is a themed `Select` (search for long lists, keyboard
  support, clear button, a listbox that flips above when there is no room) and the job tag filter a `MultiSelect`.
  The account is a menu button (`DropdownMenu`) in the sidebar and in the phone top bar. Dialogs share one `Modal`
  (focus trap, focus return, scroll lock, bottom sheet on phones), and `ConfirmDialog` replaces `window.confirm`:
  cancelling a run and deleting runs are confirmed in a dialog that shows the action's progress.
- **Button groups on every grid.** Recent runs, a job's run history, files and API tokens show their row actions as a
  button group like the jobs table (icons, labels on wide screens, red for destructive actions, 44px on phones); the
  job history puts Delete in a ⋯ menu. The live events toolbar is a group of toggles.
- **README and screenshots.** A new README with a feature overview and a screenshot gallery; `npm run screenshots`
  (Playwright) regenerates every screenshot from a running server.

- **Plugins: an icon for every plugin and module.** The server plugin cards show the package's icon
  (`GET /api/v1/qcli/plugins/installed` now returns `icon`: an emoji, or an http(s)/root-relative image URL). A plugin
  or module without one (older servers, third-party packages) gets the built-in icon of a known first-party package or
  module, matched by its .NET, Node or Python id or name (`Qodalis.Cli.Plugin.Users`, `@qodalis/cli-server-plugin-users`,
  `Users` -> 👥), else the default 🧩, which replaces the module's initial in a tinted circle. An image that fails to
  load shows the same fallback.

## 1.0.0-beta.23

- Built with Qodalis CLI 2.5.2 (`server add` refuses a server the app already has; the data explorer prints the query the server ran).

- **Tokens: New token.** A "New token" button opens a dialog that creates an API token for the signed-in user
  (`POST /api/v1/qcli/tokens`): a name, an expiry of 1–365 days (90 by default) and, optionally, the permissions to
  grant (empty: all of the user's). The token is shown once, with a copy button and a warning that it won't be shown
  again; the dialog closes only with Done, and the list refreshes. The server's refusals show in the dialog: 501
  (sign-in managed by the host application, no API tokens), 403 (signed in with an API token, or a permission the user
  lacks), 409 (name taken), 400.
- **Data explorer: SQL editor.** SQL sources get a CodeMirror 6 editor instead of the text area: syntax highlighting
  in the source's dialect (PostgreSQL, MySQL, SQLite, SQL Server, or standard SQL; servers only send `language: sql`,
  so the dialect comes from a `dialect`/`type`/`provider` field when present, else the source's name, description or
  templates), completion of keywords, tables and columns from the source's schema (loaded when the source opens;
  mixed-case, reserved and non-plain names inserted quoted the source's way: `"Users"` in PostgreSQL and SQLite,
  `` `Users` `` in MySQL, `[Users]` in SQL Server), line numbers, Ctrl+Enter / ⌘+Enter runs, colors from the dashboard theme (light and dark), line wrapping and
  16px text on phones. The editor is loaded on demand, in its own chunk, so the main bundle does not grow; MongoDB,
  Redis and other sources keep the text area. "Query this table" quotes the name and uses `TOP 100` on SQL Server.
- **Data explorer: the query as run.** When the server ran a query differently from how it was sent (it quoted a
  mixed-case name: `select * from "Users"` for `select * from Users`), its `executedQuery` shows above the result
  ("Ran as: …", also for failed and refused queries) with a button that puts it in the editor.
- **Plugins: module icons.** Each command module card shows the module's `icon` from `GET /api/v1/qcli/plugins`:
  an emoji as text, a URL (`http(s)://` or `/…`) as a small image; without one (older servers) or when the image fails
  to load, the module's initial in a tinted circle. All in the same 32px box, in theme colors.
- **External sign-in: return to the dashboard.** The host's sign-in link gets the current dashboard URL: `{returnTo}`
  in the server's `signInUrl` is replaced with it (URL-encoded), or `returnTo=<encoded URL>` is added to the query.
  The host signs the user in and returns with `#token=<session token>`, which the dashboard (also the link approval
  page) stores as its sign-in token and removes from the address bar, now also when only the fragment changes on an
  open page. The link label shows the sign-in URL without its query.

## 1.0.0-beta.22

- **Built with Qodalis CLI 2.5.1**: on a phone, a finger drag over the terminal page scrolls the terminal (it scrolled the page before), and the wheel over the panel chrome no longer scrolls the page.

## 1.0.0-beta.21

- **Built with Qodalis CLI 2.5.0** (was 2.0.1): the terminal page gets the CLI's server linking (`server add`), server command help with examples and allowed values, job tags in `server jobs` and the data explorer's read-only sources.

## 1.0.0-beta.20

- **Jobs: tags.** Each job's tags show as chips under its name and in the job detail; a row of tag chips above the
  list filters the jobs (a job must have every selected tag, ignoring case; the runs, chart and stats follow), kept in
  the URL as `?tag=`. The search matches tags too, and the job editor edits them (comma-separated). Servers without
  job tags show none of this (servers 1.0.0-beta.25).
- **Commands: aliases, examples, documentation.** Each command shows its icon and aliases as chips, and its module
  (read from `metadata.module` on older servers); the search also matches aliases and the module. Expanding a row (a
  button, so it works from the keyboard) shows the documentation, the examples and the parameters with their default,
  allowed values and example values. Servers without command metadata show the list as before (servers 1.0.0-beta.25).
- **Link a terminal.** `/qcli/admin/link?code=…` approves or denies a terminal's link request (`server add` in the
  web CLI): any user of the server signs in there (not only dashboard admins; the session stays in memory), compares
  the code, sees the device, page, address and permissions asked, then approves (an API token for their account) or
  denies. Codes typed by hand are accepted; phone layout; translated into the 10 languages.
- **API tokens.** A new page lists the signed-in user's API tokens (name, created, last used, expiry with Expired and
  Expires soon badges, permissions) and revokes them after a confirmation. Tokens created by linking a terminal
  (`link <client>`) show as linked terminals, revoked as "Unlink". With `tokens:read`, "All users" lists everyone's
  tokens with their owner. Shown when the server answers `GET /api/v1/qcli/tokens` (the users plugin).
- **Data explorer.** A new page lists the server's data sources with their language and Read-only / Writes allowed /
  Export allowed badges, and runs queries per source (templates, Ctrl/⌘+Enter, a schema panel whose "Query this
  table" fills in a query). Results show as a table with the row count, a Truncated badge and the time taken; refused
  queries (`forbidden`, `rate_limited`, `read_only`, `object_not_allowed`, `masked_column`) explain why. Shown when
  the server answers `GET /api/qcli/data-explorer/sources`.
- **Audit: data queries and links.** `data_query` entries show the source, result (rows or Failed), time, query and
  error, and a failed query counts as a failure in the chart; `link_approved` / `link_denied` show the terminal, page
  and token. The search also matches an entry's details.

## 1.0.0-beta.19

- **Logs: live tail.** The Python and .NET servers did not publish `log:entry` at all (their admin plugins only stored
  the entries), so with them new lines appeared only after a refresh; both servers now publish it, as the Node server
  did. The page's tail is covered by tests: a `log:entry` is appended below the history, filtered like it and held
  while the tail is paused.
- **Phone layout.** Below 768 px the sidebar is a drawer opened from a top bar (closed by a link, the backdrop or
  Escape); the stat cards wrap, the events panels stack, config labels sit above their controls, the search boxes take
  the row, the Commands tables scroll inside their container and the pages keep a 16 px gutter. Wider windows are
  unchanged.

## 1.0.0-beta.18

Pages update live from the server events (servers 1.0.0-beta.23, see the [server events
design](https://github.com/qodalis-solutions/web-cli/blob/main/docs/superpowers/specs/2026-11-06-server-events-design.md)).
A burst of events causes one quiet reload about 1.5 s later; the rows shown stay until the new ones arrive.

- **Jobs:** any `job:*` event reloads the job list, the run statistics and chart and the recent runs, so a run that
  starts or ends, a job triggered, changed or paused elsewhere and deleted runs show up without Refresh. Pause, resume
  and stop change the job's status at once (their events now carry it).
- **Job detail:** reloads on every event of its job, `job:updated` and `job:runs-deleted` included; while the edit
  dialog is open it waits until it closes.
- **Filesystem:** `fs:changed` in the open folder (an upload, a new folder, a delete, a move or copy into it) lists it
  again.
- **Audit:** new entries matching the event, actor and user filters appear on the first page; on later pages the reload
  waits until you return to the first page, so rows don't shift while you read.
- **Overview:** the live events panel shows one translated line per event ("Job cleanup completed in 1.5s", "User ana
  created · by admin", "Uploaded /data/a.csv") instead of raw JSON, and leaves out log entries.
- **Jobs: a run's full error.** The recent runs table and a job's history have a Details button per run (clicking a
  shortened error opens it too): status, start, end, duration, attempt and trigger, the whole error (with its stack
  trace) and a Copy button, and the run's logs. The run is fetched (`GET /jobs/{id}/history/{execId}`), since lists may
  carry a shortened error; if that fails, what the list has is shown.
- **Events:** a summary next to each event's JSON, colors by outcome (failed, deleted or revoked, created), and the
  connected clients reload on `session:*`.
- **Jobs: max concurrent runs.** The edit dialog sets how many runs of a job may go at the same time (servers
  1.0.0-beta.23; 1 by default, a whole number of at least 1). The job page shows it next to the overlap policy, and
  the job list and job page show "2 of 3 running" while several runs go and "1 queued" when a run waits. Job status
  reloads 250 ms after a job event (not 1.5 s), so even a short run shows as running.
- **Fix:** the jobs statistics showed "NaN%" as the success rate (and could show NaN durations) when no run had finished
  and the server leaves null values out of its JSON, as .NET hosts that ignore nulls do. Missing values show "—".
- **Security:** when the WebSocket ticket could not be fetched (the server down, restarting or failing), the dashboard
  connected with the bearer token in the URL (`?token=`), where proxies and access logs keep it. It now waits and
  retries; only a server without a ticket endpoint (no users plugin) gets the token form.
- **Fix:** Events listed no connected clients ("0 connected") on .NET servers, which send `{ clients, total }` instead of
  the list Node and Python send. Both forms are read.

## 1.0.0-beta.17

- **Logs:**
  - "Jump to newest" appears while you're scrolled up.
  - Pause holds new live entries while you read; Resume shows how many are waiting and adds them.
  - Each entry has a Copy button on hover.
  - Exceptions longer than three lines start collapsed ("Show N more lines").
- **Jobs:**
  - "Run again" on failed runs, on the Jobs page and on a job's history.
  - The Jobs page's recent runs table can delete runs of any job: per row, or "Delete listed runs" when a result or a chart column is picked.

## 1.0.0-beta.16

- **Jobs: delete runs.** Each finished run in a job's history has a Delete button, and "Delete finished runs" (or
  "Delete runs: failed" when the history is filtered by a result) clears them after a confirmation. Running runs are
  kept. Needs servers 1.0.0-beta.21 (`DELETE /jobs/{id}/history[/{execId}]`); shown when the job offers `delete-runs`
  (or every action).
- **Logs: older entries load when scrolling to the top** of the log viewer (or with the button there), and the entries
  in view stay where they were. Older pages are asked with the first page's time bounds, so entries written meanwhile
  (in Seq, by other services too) no longer shift the pages and repeat or skip entries.
- **Dropdowns**: a small arrow in the text color with room on the right, instead of the native arrow against the border.

## 1.0.0-beta.15

Pages are no longer static: charts, filters kept in the URL, sortable tables and a command palette. The charts use the
servers' new statistics endpoints (1.0.0-beta.19); older servers keep working, with the numbers counted from what the
page loads or the chart left out.

### Everywhere

- **Command palette** (Ctrl+K / ⌘K, or "Search…" in the sidebar): go to a page, a job or a command, or search the
  jobs, logs or audit log for what was typed.
- **Filters in the URL** on Jobs, Logs, Audit, Commands, Events and Filesystem (the folder): a filtered view can be
  reloaded, shared and gone back to.
- **Sortable columns**: click a header of the jobs, runs, history, audit and clients tables.
- Charts read on hover and keyboard focus, keep their frame while reloading and follow the theme colors.
- API errors carry the HTTP status (`ApiError`); answers that are not what an endpoint returns count as "not available".

### Overview

- **Server resources** over the last hour, 6 or 24 hours: memory, CPU and WebSocket clients, from the admin plugin's
  history (`GET /status/history`); older servers are sampled by the page while it is open.
- **Needs attention**: jobs that failed in the last 24 hours (with their success rate) and the latest errors in the
  log, or "All clear".
- **Runs over time** for the last 24 hours with the success rate; a column opens the Jobs page at that hour.

### Jobs

- Filters in one row: search (name, id, description, group), the job's status (all, active, running, paused, stopped,
  failing, each with its count), the group and a time range (last hour, 24 hours or 7 days).
- Run statistics for the range (runs, success rate, failed runs with the last failure, average, p95 and longest
  duration) and a **Runs over time** chart stacked by result; clicking a column lists its runs. The numbers come from
  `GET /jobs/stats`, counted by the server over every run; before 1.0.0-beta.19 they are counted from up to 1,000
  loaded runs (`GET /jobs/executions`, 1.0.0-beta.15), and the chart says so when there are more.
- Each job shows its last runs as a strip of results with its success rate; **Recent runs** lists runs across jobs
  (job, result, start, duration, error), filtered by result, 20 at a time.
- **Edit a job** (when it offers `update`): description, group, interval or cron schedule, max retries, timeout and
  overlap policy, checked before sending. **Cancel run** stops a run in progress (when the job offers `cancel`).
- Statistics and lists refresh shortly after a job starts or ends (server events).

### Job detail

- Statistics of the last 50 runs and a chart of their durations colored by result; clicking a column opens its logs.
- The history can be filtered by result and sorted; the page refreshes when a run of the job starts or ends.

### Logs

- **Log volume** chart: entries per level over the range, from `GET /logs/histogram` (every server since
  1.0.0-beta.19, Seq included); clicking a column shows that span's entries.
- The time range is offered for the in-memory history too.
- `?q=`, `level`, `service` and the range are read from and kept in the URL.

### Audit

- **Activity** chart by kind (failures, removals, sign-ins and creations, other) with a time range (24 hours, 7 or 30
  days, all time; the server filters by time since 1.0.0-beta.19); clicking a column lists its entries.
- **Most frequent events** and **most active users**; clicking one, or an event, user or actor in the table, filters by
  it.
- A text search over every field, filters applied as you type, and **Export CSV** of the shown entries.

### Commands

- **Most used commands** since the server started, with their failures (`GET /commands/stats`, 1.0.0-beta.19);
  runs and failures columns, sorting by name, use or failures, and `?q=` search.

### Events

- **Pause** the stream (new events wait and join on resume) and filter events by text; the type filter is kept in the
  URL.

## 1.0.0-beta.14

### Logs

- With a server that filters its logs (the .NET server since 1.0.0-beta.18), the Logs page asks it for the levels,
  text and service shown, so the history is searched as a whole rather than only the loaded page.
- A persistent history, such as Seq (`Qodalis.Cli.Plugin.Logs.Seq`), adds a service filter and a time range (live,
  the last 15 minutes, hour, 24 hours or 7 days, or from/to), tags each line with the service that wrote it when there
  are several, and shows exceptions under their message. Older entries load while the store has more, even when it
  cannot count them.
- The subtitle says where the history comes from (in memory or the store's name); live entries are added only when
  they match the filters.
- Entries are shown oldest first, so older pages load on top and live entries arrive at the bottom (the first page was
  shown newest first).
- Older servers work as before: the page filters what it loaded.

## 1.0.0-beta.13

### Terminal

- The Terminal page is shown on every server again. It is the web CLI over the server's commands, but was only shown
  when the server enabled its OS shell (`capabilities.shell`), so hosts without one (most) lost it in 1.0.0-beta.9.

## 1.0.0-beta.12

### Audit

- New **Audit** page: the users plugin's audit log (`GET /api/v1/qcli/audit`), newest first, with who did it, who or
  what it is about (`target`, e.g. `group:admins`), the details and the host's own values (`properties`), and the
  client address. Filter by event, actor and user; pages of 50. Shown when the server reports the `audit` feature
  (servers with the users plugin).

### Plugins

- The Plugins page lists the server plugins the host installed (users, admin, jobs, storage providers, ...) with their
  package id, version and description (`GET /api/v1/qcli/plugins/installed`), above the command modules. Older
  servers keep the command modules only. A host with no command modules says so instead of "No plugins installed".

### Jobs

- A job's execution history shows the job's own values for each run (`properties`, e.g. `items=32`).
- Fixed: the jobs list, a job's page and the overview showed "—" for the last run, the next run and the last
  duration, as they read field names the servers never sent (`lastRun` instead of `lastRunAt`, ...). An interval or
  timeout sent in milliseconds (.NET) is shown as a duration (`30m`) like the duration strings of Node and Python.

## 1.0.0-beta.11

### Your own name and icon

- The dashboard shows the Qodalis Solutions logo by default (browser tab, sidebar, sign-in page), instead of a "Q"
  letter.
- Servers set the dashboard's name and icon, and its terminal's name, with the admin plugin's branding
  (`Branding` in .NET, `setBranding()` in Node, `set_branding()` in Python). It reaches the dashboard as `branding`
  in `theme.json`; malformed values are dropped, and the Qodalis logo is shown when a custom icon fails to load.
  See [Name and icon](README.md#name-and-icon).

### Terminal

- The terminal's user is the dashboard's signed-in user (prompt, `whoami`, `id`, `perms`) when the server has the
  users plugin: it loads `@qodalis/cli-users` in embedded mode with the dashboard's token, and `logout` signs out of
  the dashboard. Servers signed in with the static admin password keep the terminal as before.

### Jobs

- The jobs list and detail show only the actions a job offers (`actions`, for servers whose jobs run elsewhere, such
  as a .NET `ICliJobManager`); job ids are encoded in the API paths (ids such as `fetch-rates:bnr`).
