# @qodalis/console-module-jobs

The jobs page of Qodalis Console (the web interface of a Qodalis server), a [Console extension](../../docs/extensions.md) built with the
kit. The servers' jobs plugins (Node `@qodalis/cli-server-plugin-jobs`, .NET and Python alike) embed its build and
register it (id `jobs`, group Operations, permission `jobs:read`, `widgets: ["overview", "palette"]`, `search: "/?q="`);
hosts install nothing else.

- **The jobs**: filters (search, status, group, tags) kept in the URL, the runs of the last hour, day or week as a
  chart, each job's last runs, its actions (trigger, pause, resume, stop, cancel) and the history pruning job.
- **Recent runs**: across jobs, paged by the server, with each run's details and logs.
- **A job** (`/x/jobs/<id>`): its schedule and options (editable), history retention, run history, statistics and actions.
- **Runtime jobs** (`jobs:manage`, server routes under `/api/v1/qcli/jobs/definitions`): **New job** (`/x/jobs/new`) and
  **Edit** (`/x/jobs/<id>/edit`) for a job made in the Console. *When it runs* is a cron schedule with time zone, an
  interval, an event (with a filter; only when the flows plugin is installed) or by hand only; *what it does* is a command,
  an HTTP request, a flow (the server's flows, hidden without the flows plugin) or any step type the flows plugin offers; its
  settings come from the server's schema. Permissions, retry, timeout, overlap, notify on failure, group and tags below.
  Save is disabled while the form is invalid; it sends `expectedRevision`, and a 409 keeps what was typed and offers Reload
  or Overwrite. A **Form | Code** switch shows the job as YAML, checked live (`POST /definitions/yaml/check`); going back
  to the form applies the text and is refused while it has problems. **Test run** runs the job now and shows its status,
  duration and log. The job's page has a **Versions** section (paged, Restore after a confirmation). Each job shows its
  origin (Code, File, Console) and kind; a job from a file or code has no Edit, Delete or Test run.
- **Overview**: an *Active jobs* figure, the last 24 hours' runs as a chart (a column opens the jobs at that hour),
  and failing jobs in *Needs attention*.
- **Command palette**: every job, to jump to it; "Search Jobs for …" opens the list filtered.
- Live on the `job:*` server events. Texts in the Console's 11 languages.

```bash
npm run build -w modules/jobs   # dist/extension.js, dist/extension.css
```

The servers' packages copy `dist/` at build time from the npm package or, in a workspace checkout, from a sibling
`../qodalis-console/modules/jobs/dist` (`../cli-server-dashboard/modules/jobs/dist` before the folder is renamed).
