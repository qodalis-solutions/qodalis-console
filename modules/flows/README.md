# @qodalis/console-module-flows

The Flows page of Qodalis Console (the web interface of a Qodalis server), a [Console extension](../../docs/extensions.md)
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
- **Code view** (`?view=code`, the Visual | Code switch): the flow as YAML from the server's writer in the kit `SchemaCodeEditor`
  (completion from `GET /flows/schema`, fetched like the step catalog), checked live 400 ms after typing
  (`POST /flows/yaml/check`, a newer request cancels the older one, problems underlined and listed under the editor; click
  one to move the cursor). A text without `name`/`title` keeps the flow's own. Going back to Visual (or Save, Export) applies
  the checked text to the draft as one undo step; it is refused while the text has problems, is being checked, holds more
  than one flow or renames the flow. Read-only flows show the YAML without checking it.
- **Import** (`/import`, `flows:edit`): paste YAML or JSON or choose a file (.yaml, .yml, .json, at most 256 KB), live check,
  a table of the flows the text holds (new, replaces, already exists, from a source: cannot be replaced), an "Overwrite
  existing flows" checkbox and Import (all or none). `src/builder/CodePreview.tsx` is a read-only YAML view with Copy for
  versions and runs.
- **Detail** (`/<id>`, tabs in `?tab=overview|versions|runs`): the header actions are the list's (`flowActions.tsx`, shared:
  Edit, Run, Enable/Disable, Duplicate, Export, Delete). Overview: the published graph read-only (the draft with a note when
  nothing is published, a note when the draft has unpublished changes), trigger, permissions, limits and the latest runs.
  Versions (`vpage`, `?version=n`): graph and YAML of a version, "Restore to draft" after a confirmation. Runs (`rpage`,
  `rstatus`): row click sets `?run=<id>`.
- **Run dialog** (`RunDialog.tsx`, used by the list, the detail and the builder's "Run draft"): a form from the manual trigger's
  `inputSchema`, else JSON; for an event trigger the input stands in for the event's data (with the event catalog's sample);
  "Run the draft" with `flows:edit` when the draft is not what is published.
- **Run detail** (`?run=<id>` over the detail or the all-runs page `/runs`): facts, the run's own definition coloured by
  each node's latest step (`runView.ts`: `statusByNode`, `takenEdges`), the step timeline (100 rows at a time, input/output/
  error as JSON, a cut value shows its preview), Cancel and Retry with `flows:run`. It follows `flow:run-*` events of its run,
  reloading at most once a second and not at all once the run has ended.

Texts are in the Console's 11 languages, one file per language (`src/messages.<code>.ts`); `messages.test.ts` keeps keys and
placeholders equal.

```bash
npm run build -w modules/flows   # dist/extension.js and dist/extension.css
```

## Overview, attention, palette and sources

- **Overview card** "flows": enabled flows, runs today and failed runs today (failed + timed out since local midnight), totals
  only (`size=1`); each number opens the list (`?enabled=true`), the runs page or the runs page filtered to failed runs.
- **Needs attention**: one item per flow with runs that failed in the last 24 hours (most failing first, at most 10), level
  error, linking to that flow's failed runs.
- **Command palette**: "Flow: <title>" for the first 50 flows by name (typed text is searched on the server), opening the flow.
- **Sources** (`/x/flows/sources`, `flows:admin`; a button on the list): `GET /flows/sources` with a Reload per row
  (`POST /flows/sources/{id}/reload`); a source with an error is highlighted with its message.
