# How the Console works

How the Console fits with the servers, what shows up when, live updates, server compatibility and the admin API.

## How it fits

You do not run the Console on its own. It ships as the npm package `@qodalis/console` (static files in
`dist/`), and the admin plugin of each Qodalis CLI server copies those files and serves them next to its API, at
`/qcli/admin` (see [How the servers pick up the Console](development.md#how-the-servers-pick-up-the-console)).

| Repository | Role |
| --- | --- |
| [web-cli](https://github.com/qodalis-solutions/web-cli) | The browser terminal engine with Angular, React and Vue wrappers and plugins. The Console's Terminal page uses `@qodalis/react-cli`. |
| [cli-server-node](https://github.com/qodalis-solutions/cli-server-node), [cli-server-dotnet](https://github.com/qodalis-solutions/cli-server-dotnet), [cli-server-python](https://github.com/qodalis-solutions/cli-server-python) | The servers. Their admin plugins serve this Console and its API. |
| **qodalis-console** (formerly cli-server-dashboard) | This repository. |
| [mcp-cli](https://github.com/qodalis-solutions/mcp-cli) | Local MCP server that connects Claude Code to a CLI server. |
| [pwa-cli](https://github.com/qodalis-solutions/pwa-cli) | The CLI as an installable PWA and Android app. |

## What appears when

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

## Live updates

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

## Server compatibility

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
