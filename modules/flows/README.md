# @qodalis/console-module-flows

The Flows page of Qodalis Console (the Qodalis CLI servers' admin UI), a [Console extension](../../docs/extensions.md)
built with the kit. The servers' flows plugins (Node `@qodalis/cli-server-plugin-flows`, Python
`qodalis-cli-server-plugin-flows`, .NET `Qodalis.Cli.Plugin.Flows`) embed its build and register it (id `flows`, group
`operations`, order 20, permission `flows:read`, icon `workflow`). The contract between the page and the plugins is
`web-cli/docs/superpowers/specs/2026-12-24-flows-and-events-design.md` (the admin API under `/api/v1/qcli/flows`, section 11).

The module is built up in steps; this release has the skeleton, the API client and the list:

- `src/types.ts` the plugin's data (flow, definition, node, edge, issue, version, run, step, step catalog entry, YAML result,
  definition source), with the spec's field names.
- `src/api.ts` one typed function per route of the spec's API table (`listFlows`, `createFlow`, `getFlow`, `updateFlow`,
  `deleteFlow`, `duplicateFlow`, `validateFlow`, `publishFlow`, `enableFlow`, `disableFlow`, `listVersions`, `getVersion`,
  `restoreVersion`, `runFlow`, `listRuns`, `getRun`, `listRunSteps`, `cancelRun`, `retryRun`, `getSteps`, `getSchema`,
  `checkYaml`, `exportYaml`, `importYaml`, `listSources`, `reloadSource`), on the kit's `useApi()`.

Routes below the page (`/x/flows`):

- `/` **List** (`flows:read`): name, title, trigger (an icon and a short text: "Run by hand", "On store:order.created", the cron
  text of a schedule), state (Enabled, Disabled, Draft only, Missing, and "Unpublished changes"), origin ("Console" or "From
  <source>" with the file as its tooltip) and the last run with its status and time. Search (`?q=`) and the state filter
  (`?enabled=`) in the URL, paged by the server (`?page=`, `?size=`); the list reloads (at most once a second) on `flow:*`
  server events. Actions by permission: New and Import (`flows:edit`), Run (`flows:run`; for now an empty input, the run
  dialog follows), Enable or Disable (`flows:publish`; off for a flow that was never published or is missing), Duplicate
  (`flows:edit`, asks the new name: `^[a-z][a-z0-9-]{0,59}$`), Export (downloads `<name>.flow.yaml`) and Delete
  (`flows:edit`; confirmed, and on 409 `has_active_runs` offers "Delete and cancel runs"). A flow from a source (origin `code`)
  has no Delete.
- `/new` and `/<id>/edit` **Builder** (Visual view; `flows:edit` to change, read-only without it and for a flow from a source):
  a canvas ([React Flow](https://reactflow.dev) 12, loaded when a builder opens, themed with the kit's tokens), a palette
  built only from `GET /flows/steps` (grouped, a plugin's steps appear without code here, unavailable types greyed), and a
  settings panel (the step's `SchemaForm` with the variables available at that node, a switch's cases, "When it fails",
  where each port leads: all reachable without dragging). Drag from a handle to connect (a port has one edge), Delete removes,
  Undo/Redo (Ctrl+Z), Tidy up (layered layout), Validate, Save (sends `expectedRevision`; a 409 keeps your draft and offers
  Reload or Overwrite), Publish (asks for a note, shows `invalid_definition` as the list of problems and
  `permission_escalation` as a sentence), a confirmation when leaving with unsaved changes. `/new` asks the name first.
  The pure editing is in `src/builder/definition.ts`, `history.ts`, `autoLayout.ts` and `issues.ts`.
- `/<id>`, `/import` and the Code view of the builder are pages of later steps (the detail with versions and runs, the
  import page, the YAML editor): for now they show a notice.

Texts are in the Console's 11 languages, one file per language (`src/messages.<code>.ts`); `messages.test.ts` keeps keys and
placeholders equal.

```bash
npm run build -w modules/flows   # dist/extension.js and dist/extension.css
```
