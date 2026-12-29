<h1 align="center">Qodalis Console</h1>

<p align="center">The web interface of a Qodalis server (Node.js, .NET or Python): jobs, flows, logs, events, files, data sources, users and API tokens, a terminal on the server, and a page for every plugin. By Qodalis.</p>

<div align="center">

[![npm](https://img.shields.io/npm/v/@qodalis/console.svg?label=%40qodalis%2Fconsole)](https://www.npmjs.com/package/@qodalis/console)
[![npm](https://img.shields.io/npm/v/@qodalis/console-kit.svg?label=console-kit)](https://www.npmjs.com/package/@qodalis/console-kit)
[![Build](https://github.com/qodalis-solutions/qodalis-console/actions/workflows/build.yml/badge.svg?branch=develop)](https://github.com/qodalis-solutions/qodalis-console/actions/workflows/build.yml)

[Documentation](https://console.qodalis.com) &middot;
[Qodalis CLI](https://cli.qodalis.com) &middot;
[Plugin store](https://plugins.qodalis.com) &middot;
[Changelog](CHANGELOG.md) &middot;
[Releases](https://github.com/qodalis-solutions/qodalis-console/releases)

</div>

**Qodalis** is a platform for building and running the back office of an application or a site: a server you extend with plugins, a web Console to operate it, and a command line for everything the Console does. The server (Node.js, .NET or Python, the same API on all three) runs inside your application or on its own. **Qodalis Console** is the web interface of a server. **Qodalis CLI** is the terminal, which you can embed in Angular, React, Vue or plain TypeScript and where every server feature is also a command. It all runs on your own machines: on premise, in your cloud account, or in a container next to your app.

**This repository is the Console**: the React app that each server's admin plugin serves at `/qcli/admin`. It has a page for every plugin, with permissions per person and group.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/overview-light.webp">
  <img alt="The Console overview: server health, resources over time and the jobs that need attention" src="docs/screenshots/overview-dark.webp">
</picture>

![Jobs: tabs, filters, coloured tags and run controls](docs/screenshots/jobs.webp)

More screenshots and the full feature list: [docs/features.md](docs/features.md).

## Features

- **Flows and tasks:** a visual flow builder (or YAML), runs with a trace of every step, a debugger with breakpoints, custom actions, and a task board with a "My work" view.
- **Jobs:** schedules, run history and statistics, run controls, history retention per job, and jobs created at runtime.
- **Logs, events and audit:** a live log tail with filters and a volume chart, the event stream, catalog, map and queues, and an audit log with CSV export.
- **Data and files:** a data explorer with a SQL editor and completion from the schema, and a filesystem browser (upload, download, delete).
- **Connections and secrets:** the server's connections by kind with a guided add dialog and a test, and a secrets vault with folders, versions, access rules and connected external vaults.
- **Server and access:** an overview of health and resources, System tabs for Server, Configuration, Health and Cache, plugins with their icons, users and sessions, and API tokens scoped to permissions you choose.
- **Terminal:** the Qodalis CLI in the browser, signed in as you, with the server's commands and an interactive shell when the server enables one.
- **Everywhere:** a command palette (**Ctrl+K** / **⌘K**), 11 languages, a layout for phones, a dark and a light theme you can change token by token, and your own name and icon.
- **Extensible:** plugins add their own pages, built with `@qodalis/console-kit`.

The Console leaves out the pages a server does not provide, and a failing page shows its error in place with **Retry**. How it decides: [docs/how-it-works.md](docs/how-it-works.md).

## Quick start

You do not run the Console on its own. It ships as the npm package `@qodalis/console` (static files in `dist/`), and the admin plugin of each Qodalis CLI server serves those files next to its API, at `/qcli/admin`. The admin plugin mounts the API under `/api/v1/qcli`.

### Node.js

Package `@qodalis/cli-server-plugin-admin`:

```typescript
import { createCliServer } from '@qodalis/cli-server-node';
import { CliAdminBuilder } from '@qodalis/cli-server-plugin-admin';

const { registry, builder, executor, eventSocketManager, mountPlugin } = createCliServer({ /* ... */ });

const adminPlugin = new CliAdminBuilder()
    .setCredentials('admin', 'a-strong-password') // or .setAuthProvider(usersPlugin.serverAuth)
    .build({ registry, eventSocketManager, builder, executor });

mountPlugin(adminPlugin);
```

### .NET

Package `Qodalis.Cli.Plugin.Admin`:

```csharp
builder.Services.AddCli(cli =>
{
    cli.AddAdmin();
});

// After UseWebSockets() and before MapControllers()
app.UseQodalisAdmin();
```

### Python

Package `qodalis-cli-server-plugin-admin`:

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

Then open `http://<server>/qcli/admin`. Each admin plugin's README lists every option.

### Signing in

| Server setup | How you sign in |
| --- | --- |
| With the users plugin (protected server) | A server account with the `admin:access` permission. Members of `admin` have it; grant it to another group with `groupmod ops --grant=admin:access`. |
| Without the users plugin | The admin plugin's own credentials, set in code or with `QCLI_ADMIN_USERNAME`, `QCLI_ADMIN_PASSWORD` and `QCLI_ADMIN_JWT_SECRET`. |
| Users plugin with an external auth adapter (`UseExternalAuth`) | The host application's own sign-in. The password form is not shown. |

The servers log a warning at startup while the default credentials (`admin`/`admin`) are in use. Change them for anything that is not a local test. The host-app handoff (`#token=`), the Content-Security-Policy and the other security rules are in [docs/sign-in-and-security.md](docs/sign-in-and-security.md).

### Theme, name and icon

The admin plugin takes a color scheme (`dark`, `light` or `system`, with any subset of the color tokens overridden) and a branding (name, icon, and the name the terminal shows). The tokens and the options for all three servers are in [docs/theming-and-branding.md](docs/theming-and-branding.md).

## Packages

All packages of this repository share one version and are published together.

| Package | What it is |
| --- | --- |
| [`@qodalis/console`](https://www.npmjs.com/package/@qodalis/console) | The Console: the built static files the servers' admin plugins embed (this repository's root). |
| [`@qodalis/console-kit`](https://www.npmjs.com/package/@qodalis/console-kit) | The components, theme and extension API for pages that plugins add to the Console ([`kit/`](kit/README.md)). |
| [`@qodalis/cli-server-portal`](https://www.npmjs.com/package/@qodalis/cli-server-portal) | The developer portal (guides and an API reference) that the servers' portal plugin serves ([`portal/`](portal/README.md)). |
| `@qodalis/console-module-<name>` | The Console pages the servers' plugins embed, one package per page in [`modules/`](modules): `audit`, `content`, `data-explorer`, `databases`, `docker`, `filesystem`, `flows`, `jobs`, `messaging`, `reports`, `tasks`, `tokens`, `users` and `weather`. |

Until the rename to Qodalis Console the packages were `@qodalis/cli-server-dashboard`, `@qodalis/cli-server-dashboard-kit` and `@qodalis/cli-dashboard-module-<name>`. Their last version is 1.0.0-beta.33 (the same contents as the new names at that version); they are deprecated on npm and no longer published. Install `@qodalis/console`, `@qodalis/console-kit` and `@qodalis/console-module-<name>`.

The Console is one part of the Qodalis repositories:

| Repository | Role |
| --- | --- |
| [web-cli](https://github.com/qodalis-solutions/web-cli) | Qodalis CLI: the terminal engine with Angular, React and Vue wrappers and plugins. The Console's Terminal page uses `@qodalis/react-cli`. |
| [cli-server-node](https://github.com/qodalis-solutions/cli-server-node), [cli-server-dotnet](https://github.com/qodalis-solutions/cli-server-dotnet), [cli-server-python](https://github.com/qodalis-solutions/cli-server-python) | The servers. Their admin plugins serve this Console and its API. |
| **qodalis-console** (formerly cli-server-dashboard) | This repository. |
| [mcp-cli](https://github.com/qodalis-solutions/mcp-cli) | Local MCP server that connects Claude Code to a CLI server. |
| [pwa-cli](https://github.com/qodalis-solutions/pwa-cli) | The CLI as an installable PWA and Android app. |

## Write a Console page

Plugins add their own pages: the server lists them (`GET /api/v1/qcli/console/extensions`), the Console puts them in its navigation and mounts each one's ES module at `/x/<id>`. Pages are built with `@qodalis/console-kit`, so they share the Console's look, theme and languages.

```bash
npx -y qodalis@latest init my-page --kind console
```

`qd init --kind console` scaffolds a page with the kit. The contract between server, Console and page is in [docs/extensions.md](docs/extensions.md); how to write one is in [kit/README.md](kit/README.md); a complete example is in `kit/example/` (`npm run build:example -w kit`). Install a page into a running server with `console:install` (`dashboard:install` on servers from before the rename).

## Development

CI builds with Node.js 22.

| Command | What it does |
| --- | --- |
| `npm install` | Install dependencies |
| `npm run dev` | Vite dev server; proxies `/api`, `/ws` and `/qcli/admin/theme.json` to `http://localhost:8047` (Node server) |
| `npm run dev:node` / `dev:dotnet` / `dev:python` | Dev server proxied to port 8047 / 8046 / 8048 |
| `npm run build` | Type-check and build into `dist/` |
| `npm test` | Tests (Vitest, Testing Library, jsdom), including the check that components use only theme tokens and the tests of `tools/release-notes.js` |
| `npm run lint` | ESLint |
| `npm run screenshots` | The README screenshots, into `docs/screenshots/` |
| `npm run preview` | Serve the production build |
| `npm run release` | Fast-forward `main` to `develop` (see Releases) |

The portal and the kit are workspaces: `npm test -w portal`, `npm run build -w portal`, `npm run build -w kit`. The app is built for the base path `/qcli/admin/`. More, including how the servers pick up the Console and how the screenshots are made: [docs/development.md](docs/development.md). Adding a language: [docs/languages.md](docs/languages.md).

## Releases

- Work on `feature/*` branches and open pull requests into `develop`. CI (`build.yml`) runs `npm ci`, lint, the tests and the builds of the Console, the portal and the kit with its example, and checks that every workspace package has the root's version and that a version bump brings its `CHANGELOG.md` section.
- Merge pull requests with rebase. History stays linear: no merge commits and no release pull requests.
- Every release has a `## <version>` section in [CHANGELOG.md](CHANGELOG.md). Bump the version of the root and of every workspace package (`portal`, `kit`, `modules/*`) together.
- `npm run release` fast-forwards `main` to `develop` after checking that `main` is an ancestor of `develop`, that the changelog has the version's section and that the Build workflow passed on `develop`'s head. Run it with `npm run release -- --dry-run` to only check. It needs admin rights on the repository (see the top of `tools/release.sh` for choosing the GitHub account).
- A push to `main` runs `publish.yml`: it publishes the version of every package to npm (skipping versions already published), then creates the tag `v<version>` and the GitHub release from the changelog section (`node tools/release-notes.js`). A version with a suffix such as `-beta.N` is marked as a prerelease.

## Tech stack

React 18, TypeScript, Vite, Tailwind CSS, React Router, CodeMirror 6 and `@qodalis/react-cli`; Vitest and Testing Library for tests, Playwright for the screenshots.
