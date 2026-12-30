# What the Console does

The features of the Console by area. The [README](../README.md) has the short version.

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
- Events: tabs Overview, Live (watch the event types you choose), History, Catalog (every type with who may see it and who reacts to it; custom types can be created and a test event published), Map and Queues (the consumer groups, with pause, resume, purge and dead-letter replay). Needs `events:read`.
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
- **Ctrl+B / ⌘B** collapses the sidebar to a rail of icons (and expands it again; also the button above the account menu and the palette's "Collapse menu"). Not in text fields or the terminal, where the key is the field's own. Remembered per browser.
- 11 languages: English, Español, Français, Deutsch, Português, Italiano, 日本語, 한국어, 中文, Русский and Română.
- Works on phones: a top bar with a navigation drawer, 44px touch targets, dialogs as bottom sheets, and no horizontal scrolling.
- Shared, accessible controls: themed selects and multi-selects, menus, dialogs and confirmations, all usable from the keyboard.
- Fully themeable (dark, light or system), and the name and icon can be your own. Every page keeps its filters in the URL.

## Screenshots

| | |
| --- | --- |
| ![Jobs: tabs, filters, coloured tags and run controls](screenshots/jobs.webp) **Jobs**: tabs, filters, coloured tags and a button group per job | ![A run's tooltip on a job's last-runs bar](screenshots/jobs-run-tooltip.webp) **Last runs**: a tooltip with the run's error, a click opens it |
| ![A job's page with its history retention](screenshots/job-detail.webp) **Job page**: settings, history retention, statistics and run durations | ![A job's run history with row actions and the overflow menu](screenshots/job-history.webp) **Run history**: Logs, Details, Run again, and Delete in the ⋯ menu |
| ![Recent runs across jobs](screenshots/recent-runs.webp) **Recent runs**: runs over time and every job's runs | ![Server plugins with their icons and command modules](screenshots/plugins.webp) **Plugins**: server packages with icons and command modules |
| ![Logs with the volume chart](screenshots/logs.webp) **Logs**: volume by level, filters and a live tail | ![Live events and connected clients](screenshots/events.webp) **Events**: the live stream and connected clients |
| ![Data explorer with a SQL query and its result](screenshots/data-explorer.webp) **Data explorer**: SQL editor and results | ![The terminal](screenshots/terminal.webp) **Terminal**: the Qodalis CLI, signed in as you |
| ![Filesystem with download and delete actions](screenshots/filesystem.webp) **Filesystem**: browse, upload, download, delete | ![API tokens with their permissions](screenshots/tokens.webp) **API tokens**: scoped tokens for MCP clients, CI and scripts |
| ![The audit log](screenshots/audit.webp) **Audit**: who did what, when | ![The command palette searching jobs](screenshots/command-palette.webp) **Command palette**: Ctrl+K / ⌘K |

<p>
  <img alt="The navigation drawer on a phone" src="screenshots/mobile-drawer.webp" width="240">
  &nbsp;
  <img alt="The jobs page on a phone" src="screenshots/mobile-jobs.webp" width="240">
</p>

The screenshots come from the .NET demo server (60 rate-fetch jobs with history retention) and are regenerated with
`npm run screenshots` (see [development.md](development.md#screenshots)).
