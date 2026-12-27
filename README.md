# Qodalis Console

**Qodalis** is a platform for building and running the back office of an application or a site: a server you
extend with plugins, a web Console to operate it, and a command line for everything the Console does. The server
(Node.js, .NET or Python, the same API on all three) runs inside your application or on its own; **Qodalis Console**
is the web interface of a server; **Qodalis CLI** is the terminal, which you can embed in Angular, React, Vue or plain
TypeScript and where every server feature is also a command. It all runs on your own machines: on premise, in your
cloud account, or in a container next to your app. A hosted service with a private instance per organization is
planned and not available yet.

**This repository is the Console**: the React app that each server's admin plugin serves at `/qcli/admin`. It has a
page for every plugin: jobs and their runs, flows, logs and events, files, data sources, API tokens, a terminal on the
server and more, with permissions per person and group.

[![npm](https://img.shields.io/npm/v/@qodalis/console)](https://www.npmjs.com/package/@qodalis/console)
[![Build](https://github.com/qodalis-solutions/qodalis-console/actions/workflows/build.yml/badge.svg)](https://github.com/qodalis-solutions/qodalis-console/actions/workflows/build.yml)

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/overview-light.webp">
  <img alt="The Console overview: server health, resources over time and the jobs that need attention" src="docs/screenshots/overview-dark.webp">
</picture>

## Highlights

**Flows and automation**
- Flows: build automations in a visual builder (or as YAML), publish, run and watch them. Runs show a trace of every step, and Debug mode steps through a run with breakpoints and lets you skip a step with an output of your choosing.
- Tasks, and jobs defined at runtime: create and change them from the Console without a deploy.
- Custom actions: define your own steps for flows, with inputs, a result and the permissions they need.

**Jobs, runs and retention**
- The jobs and their recent runs are on separate tabs, and the tab is kept in the URL. Filters fold away and show how many are set: search, status, group, time range, and tags picked from a multi-select with each tag in its own colour.
- Run statistics and charts: success rate, failures, average and p95 duration, runs over time, and the duration of each recent run.
- Each job's last runs show as small bars. A bar's tooltip shows the run's status, duration, error and last log lines, and a click opens the run.
- Run controls (trigger, pause or resume, stop, cancel) are one button group. Each row of the runs and history tables has its own group, with a ⋯ menu for less common actions.
- History retention per job (max age and max runs, separately for failed runs; overridden or global), and the last run of the history pruning job.
- Runs can be deleted one at a time, by result, or all finished runs. Each deletion is confirmed in a dialog that shows its progress.
- A job's settings are edited in a dialog: schedule or interval, retries, timeout, overlap policy, concurrency and tags.

**Logs, events and audit**
- Logs: level, text, service and time filters, a volume chart by level, older entries loaded when you scroll up, a live tail that can be paused, and collapsed exceptions.
- Events: Live (watch the event types you choose), History, a Catalog of every type with who may see it and who reacts to it, Delivery (groups and dead letters) and Connections. Custom event types can be created, and a test event published.
- Audit: who did what to whom, an activity chart, the most frequent events and users, filters and CSV export.

**Data and files**
- Data explorer: a SQL editor (CodeMirror, highlighted in the source's dialect, with completion from the schema), templates, read-only and export badges, and "Ran as" when the server rewrote the query.
- Filesystem: browse, upload, download and delete files, with the folder kept in the URL.

**Server and access**
- Overview: health, uptime, memory, CPU and WebSocket clients over time, and failing jobs and errors that need attention.
- Terminal: the Qodalis CLI in the browser, signed in as you, with the server's commands and an interactive shell when the server enables one.
- Plugins: the installed server packages with their icons, plus command modules you can turn on and off. Commands: what is registered and what is used most.
- Users and API tokens: server sign-in, sessions and WebSocket tickets, and API tokens for MCP clients, CI and scripts, each scoped to permissions you choose.
- System: tabs for the server (what it is), its Configuration (the server's settings, the mutable ones editable; `/system/config`, the old `/config` redirects), its Health and its Cache (its namespaces and entries, with the ability to clear them).

**Everywhere**
- **Ctrl+K / ⌘K** opens a command palette for pages, jobs and commands, and searches the jobs, logs and audit log.
- 11 languages: English, Español, Français, Deutsch, Português, Italiano, 日本語, 한국어, 中文, Русский and Română.
- Works on phones: a top bar with a navigation drawer, 44px touch targets, dialogs as bottom sheets, and no horizontal scrolling.
- Shared, accessible controls: themed selects and multi-selects, menus, dialogs and confirmations, all usable from the keyboard.
- Fully themeable (dark, light or system), and the name and icon can be your own. Every page keeps its filters in the URL.

## Screenshots

| | |
| --- | --- |
| ![Jobs: tabs, filters, coloured tags and run controls](docs/screenshots/jobs.webp) **Jobs**: tabs, filters, coloured tags and a button group per job | ![A run's tooltip on a job's last-runs bar](docs/screenshots/jobs-run-tooltip.webp) **Last runs**: a tooltip with the run's error, a click opens it |
| ![A job's page with its history retention](docs/screenshots/job-detail.webp) **Job page**: settings, history retention, statistics and run durations | ![A job's run history with row actions and the overflow menu](docs/screenshots/job-history.webp) **Run history**: Logs, Details, Run again, and Delete in the ⋯ menu |
| ![Recent runs across jobs](docs/screenshots/recent-runs.webp) **Recent runs**: runs over time and every job's runs | ![Server plugins with their icons and command modules](docs/screenshots/plugins.webp) **Plugins**: server packages with icons and command modules |
| ![Logs with the volume chart](docs/screenshots/logs.webp) **Logs**: volume by level, filters and a live tail | ![Live events and connected clients](docs/screenshots/events.webp) **Events**: the live stream and connected clients |
| ![Data explorer with a SQL query and its result](docs/screenshots/data-explorer.webp) **Data explorer**: SQL editor and results | ![The terminal](docs/screenshots/terminal.webp) **Terminal**: the Qodalis CLI, signed in as you |
| ![Filesystem with download and delete actions](docs/screenshots/filesystem.webp) **Filesystem**: browse, upload, download, delete | ![API tokens with their permissions](docs/screenshots/tokens.webp) **API tokens**: scoped tokens for MCP clients, CI and scripts |
| ![The audit log](docs/screenshots/audit.webp) **Audit**: who did what, when | ![The command palette searching jobs](docs/screenshots/command-palette.webp) **Command palette**: Ctrl+K / ⌘K |

<p>
  <img alt="The navigation drawer on a phone" src="docs/screenshots/mobile-drawer.webp" width="240">
  &nbsp;
  <img alt="The jobs page on a phone" src="docs/screenshots/mobile-jobs.webp" width="240">
</p>

The screenshots come from the .NET demo server (60 rate-fetch jobs with history retention) and are regenerated with
`npm run screenshots` (see [Development](#development)).

## How it fits

You do not run the Console on its own. It ships as the npm package `@qodalis/console` (static files in
`dist/`), and the admin plugin of each Qodalis CLI server copies those files and serves them next to its API, at
`/qcli/admin` (see [How the servers pick up the Console](#how-the-servers-pick-up-the-console)).

| Repository | Role |
| --- | --- |
| [web-cli](https://github.com/qodalis-solutions/web-cli) | The browser terminal engine with Angular, React and Vue wrappers and plugins. The Console's Terminal page uses `@qodalis/react-cli`. |
| [cli-server-node](https://github.com/qodalis-solutions/cli-server-node), [cli-server-dotnet](https://github.com/qodalis-solutions/cli-server-dotnet), [cli-server-python](https://github.com/qodalis-solutions/cli-server-python) | The servers. Their admin plugins serve this Console and its API. |
| **qodalis-console** (formerly cli-server-dashboard) | This repository. |
| [mcp-cli](https://github.com/qodalis-solutions/mcp-cli) | Local MCP server that connects Claude Code to a CLI server. |
| [pwa-cli](https://github.com/qodalis-solutions/pwa-cli) | The CLI as an installable PWA and Android app. |

### What appears when

Terminal, Jobs, Filesystem and Audit appear only when the server provides them: the shell from
`GET /api/v1/qcli/capabilities` (`shell: true`), jobs, filesystem and audit from the admin status (`enabledFeatures`), or,
on servers whose status has no `enabledFeatures`, from the plugin list (`/plugins`). They are left out of the
sidebar, and a direct link to one of them shows "Not enabled on this server" instead of a page that would fail.

The Console keeps **one** events WebSocket for the whole session (not one per page). When it drops, it reconnects
after 1 s, 2 s, 4 s … up to 30 s; the delay starts over once a connection has stayed up for 10 seconds.

A failing page or panel shows its error in place, with **Retry**, instead of taking down the whole Console.

The charts use the servers' statistics endpoints (`/jobs/stats`, `/logs/histogram`, `/status/history`,
`/commands/stats`, servers since 1.0.0-beta.19); with older servers the Console counts what it loads, samples the
status itself, or leaves the chart out.

The Console keeps **one** events WebSocket for the whole session (not one per page). When it drops, it reconnects
after 1 s, 2 s, 4 s … up to 30 s; the delay starts over once a connection has stayed up for 10 seconds.

### Live updates

Pages follow the server events (`/ws/v1/qcli/events`, flat JSON `{type, timestamp, ...fields}`) and reload what they
show about 1.5 s after a burst of events, keeping the current rows until the new ones arrive:

| Page | Reloads on |
| --- | --- |
| Jobs | any `job:*`: the job list, the run statistics and chart, and the recent runs; `job:paused`/`resumed`/`stopped` change the job's status at once |
| Job detail | any `job:*` of that job (runs, `job:updated`, `job:runs-deleted`); waits while its settings are being edited |
| Overview | job runs chart on any `job:*`; the activity panel shows one readable, translated line per event (log entries left out) |
| Filesystem | `fs:changed` of an entry of the open folder (or of the folder itself) |
| Audit | `audit:recorded` matching the event, actor and user filters; on later pages it waits until you return to the first |
| Events | every event, with a one-line summary next to its JSON; connected clients on `session:*` |
| Logs | `log:entry` (a log line of the server): appended below the history at once, filtered like it, held while the tail is paused |

The events come from servers 1.0.0-beta.23; with older servers only the jobs events (`job:started`, `job:completed`,
...) arrive and the other pages reload when you ask them to.

### Server compatibility

The Console works with older servers and leaves out what they do not send:

| Feature | Needs servers |
| --- | --- |
| Job history retention (`historyRetention` on each job) and the history pruning job | 1.0.0-beta.28 |
| Run ids in the last runs of `GET /jobs/stats` (older servers: the Console finds the run by its start time among the job's last 50) | 1.0.0-beta.28 |
| Job tags | 1.0.0-beta.25 |
| Live events for every page (logs, filesystem, audit, sessions); running runs and max concurrent runs | 1.0.0-beta.23 |
| Deleting runs | 1.0.0-beta.21 |
| Statistics endpoints (job, log, status and command charts) | 1.0.0-beta.19 |
| Runs across jobs (Recent runs) | 1.0.0-beta.15 |

## Enabling it on a server

Each admin plugin mounts the API under `/api/v1/qcli` and the Console under `/qcli/admin`.

**Node.js** (`@qodalis/cli-server-plugin-admin`)

```typescript
import { createCliServer } from '@qodalis/cli-server-node';
import { CliAdminBuilder } from '@qodalis/cli-server-plugin-admin';

const { registry, builder, executor, eventSocketManager, mountPlugin } = createCliServer({ /* ... */ });

const adminPlugin = new CliAdminBuilder()
    .setCredentials('admin', 'a-strong-password') // or .setAuthProvider(usersPlugin.serverAuth)
    .build({ registry, eventSocketManager, builder, executor });

mountPlugin(adminPlugin);
```

**.NET** (`Qodalis.Cli.Plugin.Admin`)

```csharp
builder.Services.AddCli(cli =>
{
    cli.AddAdmin();
});

// After UseWebSockets() and before MapControllers()
app.UseQodalisAdmin();
```

**Python** (`qodalis-cli-server-plugin-admin`)

```python
from qodalis_cli_admin import AdminBuildDeps, CliAdminBuilder

admin_plugin = (
    CliAdminBuilder()
    .set_credentials("admin", "a-strong-password")  # or .set_users_plugin(users_plugin)
    .build(AdminBuildDeps(
        registry=result.registry,
        event_socket_manager=result.event_socket_manager,
        builder=result.builder,
    ))
)
result.mount_plugin(admin_plugin)
```

Then open `http://<server>/qcli/admin`. See each server's admin plugin README for every option.

### Sign-in

| Server setup | How you sign in |
| --- | --- |
| With the users plugin (protected server) | A server account with the `admin:access` permission. Members of `admin` have it; grant it to another group with `groupmod ops --grant=admin:access`. |
| Without the users plugin | The admin plugin's own credentials, set in code or through the variables below. |
| Users plugin with an external auth adapter (`UseExternalAuth`) | The host application's own sign-in, see [Sign in with the host app's session](#sign-in-with-the-host-apps-session). The password form is not shown. |

| Variable | Default | Purpose |
| --- | --- | --- |
| `QCLI_ADMIN_USERNAME` | `admin` | Admin user name |
| `QCLI_ADMIN_PASSWORD` | `admin` | Admin password |
| `QCLI_ADMIN_JWT_SECRET` | random per start | Secret that signs Console tokens |

The servers log a warning at startup while the default credentials are in use. Change them for anything that is not a
local test.

On startup the Console asks `GET /api/v1/qcli/auth/mode` which sign-in to show. Servers without that endpoint
(404) or that can't be reached are treated as `password`.

### Sign in with the host app's session

When the server's users plugin delegates authentication to your application, `/auth/mode` answers
`{ "mode": "external", "signInUrl": "…" }` and the Console:

- shows **Sign in at `<signInUrl>`** with a **Retry** button instead of the username/password form (or, without a
  `signInUrl`, tells users to sign in through the host application);
- goes to that screen on any 401 (an expired host token, for example);
- never sends or advertises the static `QCLI_ADMIN_USERNAME`/`QCLI_ADMIN_PASSWORD`: the server answers its login
  endpoint with 501 in this mode.

**Handoff.** The host opens the Console with its bearer token in the URL fragment:

```ts
// In the host app, for a signed-in admin
window.location.href = `/qcli/admin/#token=${encodeURIComponent(accessToken)}`;
```

A fragment is never sent to servers or written to their logs. On startup the Console reads `#token=`, stores it as
its admin token (`localStorage['qcli_admin_token']`), removes it from the address bar with `history.replaceState`
(other fragment parameters are kept) and sends it as `Authorization: Bearer …` on every API call. The server's
external auth adapter validates it like any other request from the host. If the host's adapter authenticates with
its own cookie instead, the Console needs no handoff: **Retry** checks the session again.

Anyone can craft a link with their own session token, so the Console stores a `#token=` silently only when it was
expected:

- **The sign-in it started.** When the person clicks a provider button or the link to your `SignInUrl`, the Console
  stores a random single-use nonce (10 minutes) and puts it in the URL it asks to come back to
  (`…/qcli/admin/?handoff=<nonce>`; your sign-in page returns to that `returnTo` as it is, with `#token=`). The token is
  accepted only when the returning URL carries the same `handoff`. Any Console load without a token, a failed sign-in
  and a page restored from the back/forward cache forget the nonce.
- **A full page load opened from your own pages.** `document.referrer` on the Console's own origin or on the origin of
  the `SignInUrl` is trusted too, so a host application can open `/qcli/admin/#token=…` itself. This trusts **every
  page of those origins**: do not show outsiders' links to the Console there without `rel="noreferrer"`. A change of
  the fragment of an open page never trusts the referrer.

Anything else (a pasted link, an unknown site) stores nothing: the Console asks once ("Sign in from a link? … Continue
as <name>") and continues only when the person agrees. So **open the Console from your own origin without
`noreferrer`** (no `rel="noreferrer"`, no `window.open(url, '_blank', 'noreferrer')`, no `Referrer-Policy: no-referrer`
on the page), or the visitor confirms once.

Server side, set the sign-in page with the admin plugin's `SignInUrl` option (.NET:
`AddAdmin(o => o.SignInUrl = "https://app.example.com/sign-in")`): an absolute http(s) URL or a root-relative path.

### Security

- On protected servers the Console token is a server session: **Sign out** ends it
  (`DELETE /api/v1/qcli/sessions/current`), and revoking the session elsewhere (`session-kick`, disabling the user)
  signs the Console out on its next request.
- WebSocket connections (events, terminal) on protected servers never put the token in the URL. Each connection
  first gets a single-use ticket from `POST /api/v1/qcli/sessions/ws-ticket`. Servers without the users plugin still
  accept `?token=`.
- The Console is served from the server's own origin, so no CORS configuration is needed.
- `ssh` from the embedded terminal follows the server's remote shell policy; see the server READMEs.
- **Content-Security-Policy.** The built `index.html` carries a strict policy as a `<meta http-equiv>` tag
  (`csp.ts`, added by `vite build` only, so `npm run dev` and HMR are unaffected):

  ```
  default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob: https://unpkg.com https://cdn.jsdelivr.net;
  style-src 'self' 'unsafe-inline'; img-src 'self' data: https://cdn.jsdelivr.net; font-src 'self';
  connect-src 'self' https://plugins.qodalis.com https://registry.npmjs.org https://unpkg.com https://cdn.jsdelivr.net;
  worker-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'
  ```

  Plugins' pages run inside the Console with the signed-in admin's token, so every request stays on the server's
  origin, apart from the read-only package hosts the embedded terminal's `pkg add` uses (the plugin store, the npm
  registry, unpkg and jsDelivr): `fetch`, WebSockets (same-host `ws:`/`wss:` are covered by `'self'`), images,
  beacons, forms, frames and scripts to or from any other origin are blocked. `'wasm-unsafe-eval'` lets the terminal run the CLI's WebAssembly;
  `'unsafe-eval'` is not allowed. Consequence: images (branding icon) must be served by the server itself, be
  `data:` URLs or come from jsDelivr (others fall back to the default icon). `frame-ancestors` has no effect in a meta tag: a server that wants to forbid framing
  sends it as a response header.
- **Installing a Console plugin (`console:install`, or `dashboard:install` as servers before the rename call it) amounts to full admin**: its code runs in the Console page
  with the signed-in admin's session, and can call every API that admin may. The policy above stops it from sending
  data elsewhere, not from using the session. Install only from publishers you trust.

## Color scheme

Every color in the Console is a token, so you can match the Console to your own design. Set the scheme in the
admin plugin's options on the server; the same option shape works on all three servers.

```jsonc
{
  "mode": "system",              // "dark" (default), "light", or "system" to follow the browser
  "light": { "primary": "#2a6bba", "background": "#f1f6fa" },  // any subset of the tokens below
  "dark":  { "primary": "#4f9be0", "background": "#0d1823" }
}
```

**Node.js**

```typescript
const adminPlugin = new CliAdminBuilder()
    .setTheme({
        mode: 'system',
        light: { primary: '#2a6bba', primaryHover: '#1f5596', accent: '#2a6bba', background: '#f1f6fa',
                 backgroundAccent: '#f1f6fa', surface: '#ffffff', border: '#d9e3ec', text: '#142231', muted: '#5d6f82' },
        dark: { primary: '#4f9be0', primaryHover: '#3f8ad3', onPrimary: '#0d1823', accent: '#4f9be0',
                background: '#0d1823', backgroundAccent: '#0d1823', surface: '#13212f', border: '#22364a',
                text: '#e6eef6', muted: '#93a6b9' },
    })
    .build({ registry, eventSocketManager, builder, executor });
```

**.NET**

```csharp
cli.AddAdmin(o =>
{
    o.Theme.Mode = AdminThemeMode.System;
    o.Theme.Light = new AdminThemeColors { Primary = "#2a6bba", Background = "#f1f6fa", Text = "#142231" };
    o.Theme.Dark = new AdminThemeColors { Primary = "#4f9be0", Background = "#0d1823", Surface = "#13212f" };
});
```

**Python**

```python
admin_plugin = (
    CliAdminBuilder()
    .set_theme({
        "mode": "system",
        "light": {"primary": "#2a6bba", "background": "#f1f6fa", "text": "#142231"},
        "dark": {"primary": "#4f9be0", "background": "#0d1823", "surface": "#13212f"},
    })
    .build(deps)
)
```

Python also accepts snake_case token keys (`primary_hover`).

Each value must be a plain CSS color: hex (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`), a color function with numeric
arguments (`rgb()`, `rgba()`, `hsl()`, `hsla()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()`) or a named color
(`white`, `transparent`). The server rejects anything else at startup (an unknown mode or token, `var()`, `url()`,
`;` and the like), so a theme cannot inject CSS. Translucent values work: the default dark surfaces are white at a few
percent opacity over the background.

How it reaches the Console: the server publishes the validated scheme at `GET /qcli/admin/theme.json` (public, like
the Console files, because the sign-in page uses it too), for example
`{"mode":"light","dark":{},"light":{"primary":"#2a6bba"}}`. The Console loads it before its first render and
writes the tokens as CSS custom properties on `:root`. Tokens you leave out, a missing file or an invalid value keep the
defaults below. The page shows the dark or light set according to `mode`; with `system` it follows the browser's
`prefers-color-scheme` and switches live.

The dark defaults are a deep navy page, darker than the CLI panel's gray, so cards, the sidebar and popovers stand out as lighter layers, with the panel's indigo and violet accents and status colors light enough to read on every layer; a cool gray page with a lighter sidebar and near-white cards, white fields with a visible border, and text and status colors dark enough to read on every layer in light.

| Token | CSS variable | Used for | Dark default | Light default |
| --- | --- | --- | --- | --- |
| `primary` | `--qcli-primary` | Primary buttons, active navigation, toggles, focus rings | `#8a95f8` | `#4a41e0` |
| `primaryHover` | `--qcli-primary-hover` | Primary buttons on hover | `#a5b4fc` | `#4338ca` |
| `onPrimary` | `--qcli-on-primary` | Text and icons on `primary` | `#0f1524` | `#ffffff` |
| `accent` | `--qcli-accent` | Highlighted text: links, command names, active items | `#a78bfa` | `#6d28d9` |
| `background` | `--qcli-background` | Page background | `#0f1524` | `#e6e9f0` |
| `backgroundAccent` | `--qcli-background-accent` | Start of the page background gradient (set it to `background` for a flat page) | `#141b2b` | `#eceef4` |
| `sidebar` | `--qcli-sidebar` | Sidebar background | `#171f30` | `#f1f3f8` |
| `surface` | `--qcli-surface` | Cards, panels and tables | `rgba(255, 255, 255, 0.05)` | `#f9fafc` |
| `popover` | `--qcli-popover` | Dialogs and dropdown menus (opaque) | `#1a2233` | `#ffffff` |
| `control` | `--qcli-control` | Inputs, secondary buttons, chips | `rgba(255, 255, 255, 0.09)` | `rgba(15, 23, 42, 0.08)` |
| `controlHover` | `--qcli-control-hover` | Inputs and secondary buttons on hover | `rgba(255, 255, 255, 0.14)` | `rgba(15, 23, 42, 0.14)` |
| `field` | `--qcli-field` | Background of text fields, selects and editors | `rgba(255, 255, 255, 0.05)` | `#ffffff` |
| `fieldBorder` | `--qcli-field-border` | Border of text fields, selects and editors (keep it at 3:1 against the field and the page) | `#7a8393` | `#767f8d` |
| `border` | `--qcli-border` | Borders and dividers | `#2c3648` | `#ced4de` |
| `overlay` | `--qcli-overlay` | Backdrop behind dialogs | `rgba(0, 0, 0, 0.6)` | `rgba(17, 24, 39, 0.5)` |
| `heading` | `--qcli-heading` | Headings and values | `#ffffff` | `#0b1220` |
| `text` | `--qcli-text` | Body text | `rgba(255, 255, 255, 0.87)` | `#172033` |
| `muted` | `--qcli-muted` | Secondary text and labels | `rgba(255, 255, 255, 0.66)` | `#3b4658` |
| `subtle` | `--qcli-subtle` | Hints, placeholders, timestamps | `rgba(255, 255, 255, 0.54)` | `#515b6b` |
| `success` | `--qcli-success` | Success states | `#42ba53` | `#15682d` |
| `warning` | `--qcli-warning` | Warning states | `#f08a42` | `#993d00` |
| `error` | `--qcli-error` | Errors and destructive actions | `#fa7d77` | `#ab1c26` |
| `info` | `--qcli-info` | Informational states | `#5ea9ff` | `#0856b4` |

The embedded terminal keeps the CLI's own terminal theme (change it there with the `theme` command).

## Name and icon

By default the Console is "Qodalis Console" with the Qodalis Solutions logo (`public/qodalis-icon.svg`). An
application that ships it under its own name sets the admin plugin's branding: the name and icon of the browser tab,
the sidebar and the sign-in page, and the name its terminal shows in the welcome banner.

```csharp
cli.AddAdmin(o => { o.Branding.Name = "RateBell"; o.Branding.IconUrl = "/favicon.svg"; o.Branding.CliName = "RateBell CLI"; });
```

```ts
new CliAdminBuilder().setBranding({ name: 'RateBell', iconUrl: '/favicon.svg', cliName: 'RateBell CLI' });
```

```python
CliAdminBuilder().set_branding({"name": "RateBell", "icon_url": "/favicon.svg", "cli_name": "RateBell CLI"})
```

The icon is an absolute http(s) URL, a root-relative path or a base64 `data:image` URL (the Console's
Content-Security-Policy shows only images of the server's own origin, jsDelivr and `data:` URLs, see [Security](#security));
the servers validate the
values at startup. They reach the Console as `branding` in `theme.json`
(`{ "name": "RateBell", "icon": "/favicon.svg", "cli": { "name": "RateBell CLI" } }`), read before the first render;
the Console drops anything malformed and falls back to the Qodalis logo when a custom icon fails to load. The
terminal's copyright line, docs link and `version` stay Qodalis CLI's (`version` adds the name).

### Using the tokens in the Console code

The tokens live in `src/theme/tokens.ts` and Tailwind exposes each one as a color (`bg-primary`, `text-muted`,
`border-border`, `bg-error/10`); opacity modifiers work with any color format. The stock Tailwind palette is turned
off, and `npm test` fails on a stock color class (`text-slate-400`) or a literal color in a component, so new UI stays
themeable.

## Admin API

The admin plugins expose these endpoints under `/api/v1/qcli`. Everything except `/auth/mode` and login requires a
token.

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/auth/mode` | GET | Which sign-in to show: `{ "mode": "password" \| "external", "signInUrl": string \| null }` |
| `/auth/login` | POST | Sign in, returns a token (501 with `code: "EXTERNAL_AUTH"` in external mode) |
| `/auth/me` | GET | Current user |
| `/status` | GET | Health, uptime, memory, connections, features |
| `/config` | GET, PUT | Read configuration sections, update mutable settings |
| `/plugins` | GET | Registered modules and their processors |
| `/plugins/:id/toggle` | POST | Enable or disable a module |
| `/logs` | GET | Query logs (`level`, `search`, `limit`, `offset`) |
| `/ws/clients` | GET | Connected WebSocket clients |

The other pages use the standard server API (`/api/v1/qcli/commands`, `/api/v1/qcli/jobs`, `/api/qcli/fs/*`,
`/api/v1/qcli/capabilities`, `/ws/v1/qcli/events`).

## Languages

English, Español, Français, Deutsch, Português, Italiano, 日本語, 한국어, 中文 and Русский. The Console starts in the
browser's language (English otherwise); the language picker at the bottom of the sidebar (or the navigation drawer on phones) changes it and the choice is remembered per
browser. Dates, numbers and relative times follow the language, and the embedded terminal switches too through the CLI
language packs (`@qodalis/cli-lang-*`).

To add or change text:

- Messages live in `src/i18n/messages/<area>.ts`, one file per page with all languages side by side. English is the
  source; a missing translation falls back to English.
- Read them with `const { t } = useI18n()` and `t('jobs.title')`. Keys are type-checked, so a typo fails the build.
- Placeholders: `'{count} entries shown'` with `t('logs.shown', { count })`. Plurals: define `key_one` and `key_other`
  (plus `key_few` / `key_many` where the language needs them) and pass `count`.
- Dates and numbers: `formatDate`, `formatRelative` and `formatNumber` from the same hook.
- A new language goes into `src/i18n/locales.ts` and gets a block in each message file.

## Development

CI builds with Node.js 22.

| Command | What it does |
| --- | --- |
| `npm install` | Install dependencies |
| `npm run dev` | Vite dev server; proxies `/api`, `/ws` and `/qcli/admin/theme.json` to `http://localhost:8047` (Node server) |
| `npm run dev:node` / `dev:dotnet` / `dev:python` | Dev server proxied to port 8047 / 8046 / 8048 |
| `npm run build` | Type-check and build into `dist/` |
| `npm test` | Tests (Vitest, Testing Library, jsdom): the pages, the shared components (select, menu, dialog, button group, tooltip) and their keyboard support, theme parsing and validation, the check that components use only theme tokens, sign-in modes and the `#token=` handoff, the events socket and its backoff, feature gating |
| `npm run lint` | ESLint |
| `npm run screenshots` | The README screenshots, into `docs/screenshots/` (see below) |
| `npm run preview` | Serve the production build |

Any other target works with `VITE_PROXY_TARGET=http://host:port npm run dev`. The app is built for the base path
`/qcli/admin/`.

**Screenshots.** `npm run screenshots` (Playwright) signs in to a running server and saves every screenshot of this
README as WebP: desktop at 1440×900, phone at 390×844, both at 2x, and the overview in both color schemes, cut above its "Needs attention" list. Build first
(`npm run build`), because the server serves the Console from the sibling `dist`. Set `QCLI_URL` for the server
(default `http://localhost:8046`, the .NET demo), `QCLI_ADMIN_URL` to shoot another build (for example the dev server
at `http://localhost:5173/qcli/admin/`), `QCLI_USER` and `QCLI_PASSWORD` (default `root`/`root`), and `ONLY` for some
shots (`ONLY=jobs,logs`). An empty filesystem gets a few sample files first. Two API tokens are created for the tokens
shot and revoked right after it. The first run on a machine needs `npx playwright install chromium`.

`dev` and `build` first copy the CLI's optional WebAssembly module from `node_modules/@qodalis/cli` into
`public/assets/wasm/` (`scripts/copy-wasm.mjs`, git-ignored). Without it the terminal falls back to JavaScript.

### How the servers pick up the Console

Each admin plugin copies the Console at build time. It prefers a sibling checkout of this repository
(`../qodalis-console/dist`, then `../cli-server-dashboard/dist`, the folder's name before the rename; run
`npm run build` here first) and otherwise uses the published npm package: `@qodalis/console`, then
`@qodalis/cli-server-dashboard`. Module builds are found the same way (`…/modules/<name>/dist`,
`@qodalis/console-module-<name>`, then `@qodalis/cli-dashboard-module-<name>`).

| Server | Copied by | Served from |
| --- | --- | --- |
| Node.js | `npm run build` in `plugins/admin` (`prebuild` runs `scripts/copy-console.js`) | `plugins/admin/console/` |
| Python | `python scripts/copy_console.py` in `plugins/admin`; also resolved at runtime from `node_modules` or the sibling checkout | `plugins/admin/qodalis_cli_admin/console/` |
| .NET | `dotnet build` of `Qodalis.Cli.Plugin.Admin` (runs `npm install` itself when neither source exists) | Embedded in the plugin assembly (staged in `wwwroot/admin/`) |

Servers released before the rename use the old script and folder names (`copy-dashboard`, `dashboard/`).

The servers' Docker images install the npm package, so they ship the published version. After publishing a new
Console, refresh the admin plugins' lockfiles.

## Developer portal (`portal/`)

The repository also holds `@qodalis/cli-server-portal`, the developer portal the servers' portal plugin serves
(guides and an API reference). It is an npm workspace that reuses the Console's theme and components:
`npm test -w portal`, `npm run build -w portal` (into `portal/dist/`). See [portal/README.md](portal/README.md).

## Extensions and the kit (`kit/`)

Plugins add their own pages to the Console: the server lists them (`GET /api/v1/qcli/console/extensions`), the
Console puts them in its navigation and mounts each one's ES module at `/x/<id>`. Pages are built with
`@qodalis/console-kit`, the workspace in `kit/` that also holds the components the Console itself
uses, so they share its look, theme and languages. Contract: [docs/extensions.md](docs/extensions.md); how to write
one: [kit/README.md](kit/README.md); an example: `kit/example/` (`npm run build:example -w kit`).

## Releases

Pull requests go into `develop`; CI (`build.yml`) runs `npm ci`, `npm run lint`, then the tests and the build of the
Console, the portal and the kit (with its example extension). A push to `main` publishes the packages' versions to npm
(`publish.yml`: `@qodalis/console`, `@qodalis/cli-server-portal`, `@qodalis/console-kit` and every
`@qodalis/console-module-<name>`), skipping versions that already exist.

**Old package names.** Until the rename to Qodalis Console the packages were `@qodalis/cli-server-dashboard`,
`@qodalis/cli-server-dashboard-kit` and `@qodalis/cli-dashboard-module-<name>`. Their last version is 1.0.0-beta.33
(the same contents as the new names at that version); they are deprecated on npm and no longer published. Install
`@qodalis/console`, `@qodalis/console-kit` and `@qodalis/console-module-<name>`.

## Tech stack

React 18, TypeScript, Vite, Tailwind CSS, React Router, CodeMirror 6, `@qodalis/react-cli`; Vitest and Testing Library for tests, Playwright for the screenshots.
