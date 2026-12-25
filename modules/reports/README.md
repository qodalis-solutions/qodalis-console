# @qodalis/console-module-reports

The Reports page of Qodalis Console (the web interface of a Qodalis server), a [Console extension](../../docs/extensions.md)
built with the kit. The servers' reports plugins (Node `@qodalis/cli-server-plugin-reports`, Python
`qodalis-cli-server-plugin-reports`, .NET `Qodalis.Cli.Plugin.Reports`) embed its build and register it (id `reports`,
group `insights`, permission `reports:read`, icon 📊). The contract between the page and the plugins is
`web-cli/docs/superpowers/specs/2026-12-19-reports-plugin-design.md` (the admin API under `/api/v1/qcli/reports`).

Routes below the page (`/x/reports`):

- `/` **List** (`reports:read`): search, category, favorites and origin in the URL (`?q=`, `?category=`, `?favorite=true`,
  `?origin=`), paged by the server; New and Import JSON with `reports:write`.
- `/<id>` **Viewer**: the parameter form (one input per parameter type; the values are in the URL as `?p.<key>=…`, so a
  link opens the same run), the blocks on a 12-column grid (one column below `sm`, an error boundary per block), the
  export menu (the formats `/capabilities` announces under `reports.formats`, downloaded with the Console's sign-in under
  the server's file name), Duplicate, Edit and Delete (reports made in the Console only), favorite, copy link. Tabs
  `?tab=runs` (history, paged as `runpage`/`runsize`; `?run=<id>` opens a stored run) and `?tab=schedules` (only when the
  server announces `reports.schedules` and the user has `reports:schedule`).
- `/new`, `/<id>/edit` **Builder** (`reports:write`): details, parameters, datasets in Visual or SQL mode (the shared kit
  `SqlEditor` with `@name` completion), a 200-row preview per dataset, blocks (chart, stat, table, text forms fed by the
  preview's columns), move up/down, a live preview of the whole report, JSON import and export. Save stays disabled while
  the definition has problems (they are listed); a 409 `stale_version` offers Reload or Keep my edits.
- **Overview**: stat and chart blocks can be pinned (stored per user in the browser's local storage); the module's
  Overview card runs each pinned report once with the parameters it was pinned with.

The charts, stat blocks and typed tables are the kit's (`Chart`, `StatBlock`, `ReportTable`, `formatReportValue`).
