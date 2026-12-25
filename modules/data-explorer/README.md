# @qodalis/console-module-data-explorer

The data explorer page of Qodalis Console (the web interface of a Qodalis server), a [Console extension](../../docs/extensions.md) built
with the kit. The servers' data explorer plugins embed its build and register it (id `data-explorer`, group Data,
permission `data:query`, served at `/qcli/modules/data-explorer`); hosts install nothing else.

The page is a database workbench for every kind of source the server has (SQL, MongoDB, Redis, Elasticsearch, anything
a plugin adds), driven by what each source says it can do.

## What it offers

- **Sources**: a picker with the language, dialect, read-only, export and connection state of each source.
- **Object tree** (left pane): the tables, collections, keys or indexes of the source, paged and searched by the server,
  with the fields of an object loaded when it opens. Per object: open (browse), query (a starter query), count, describe
  (fields, indexes, references, properties, a sample), copy the name, insert the name into the editor. The words follow the
  source (`terms`): "table", "collection", "key", "index".
- **Tabs**: query tabs and object tabs (at most 20), kept per user and server across reloads; rename (double click, F2), close
  (a tab whose text changed asks first), middle click.
- **Editor**: the query language's highlighting and completion (SQL by dialect with the schema and `@parameters`/`:parameters`; MongoDB,
  Redis and Elasticsearch with their own words), run the selection or everything, run the statement under the cursor, Cancel
  (or "Stop waiting" when the source can only stop the request), Explain, Format, templates, the parameters panel (see below). One SQL scanner (`src/editor/sqlScan.ts`, linear, dialect-aware: `'..'` doubling, MySQL backslash escapes, PostgreSQL `E'..'` and `$tag$`, quoted names per dialect, `--`, `#`, nested block comments) serves Format, Run statement, Explain at the cursor and the parameters panel, so Format never changes the text of a string, a quoted name or a comment, and a text with an unterminated string is left as it is (Format) or not run (Run statement), with a notice. A run that is still going stays visible, with Cancel and its timer, when you switch to another source. The bar under the editor never scrolls away; the editor area is 45% of the column by default (the divider's position is kept once dragged).
- **Parameters**: write `@name` in the query (`:name` works too and is sent as `@name`) and the Parameters panel gets a row for it, in the order of the text; there is nothing to add or remove by hand. The panel is a side column on a wide page and opens under the editor on a narrow one, and has three views. **Form**: one typed control per parameter (Auto, Text, Number, Integer, Boolean, Date, Date and time, List, Null; Auto sends a plain number as a number, `true`/`false` as a boolean and anything else as text), required marks, and the value remembered per tab. **Raw**: the same values as one JSON document, edited in the code editor, two-way with the form (a key the document lacks is added as `null /* missing */`, which is "no value yet" and is not sent as null). **Preview**: the statement, the parameters and their types (`parameterTypes`) exactly as they are sent, with Copy. Run does not call the server while a used parameter has no value, and says which.
  **Exact numbers**: `parameterTypes` names the type of each sent parameter (Text `text`, Number `number`, Integer `integer`, Boolean `boolean`, Date `date`, Date and time `datetime`, Null `null`, a List the type of its items; Auto is what it inferred, and a number text a double cannot hold, `12345678901234567890` or `0.12345678901234567891`, goes as a string typed `integer` or `decimal`). Integer takes up to 40 digits and sends what a double cannot hold as a string, so the server binds it exactly. The server's `invalid_parameter` ("Invalid parameter @name: ...") opens the panel, focuses that field and shows the message there until the value changes. Older servers ignore `parameterTypes`. The parameters in the text are highlighted, and one without a value is underlined.
- **Results**: one sub-tab per result set, messages, the plan, a chart; a grid with sorting, a record panel, copy and export.
  Copy as CSV or TSV writes text that starts with `=`, `+`, `-`, `@`, a tab or a carriage return with a leading `'`, so a
  spreadsheet does not run it as a formula: the same rule as the server's CSV export (plain numbers are left alone). "Copy raw
  values" in the Copy menu turns that off; JSON and SQL INSERT are never changed (INSERT writes a masked value `***` as NULL).
  Export sends the text the run sent (never the label of a result set), and the server runs it **again**: a read with side
  effects (`SELECT nextval(...)`) runs twice. A decimal or integer that a JavaScript number cannot hold digit for digit
  (more than 15 significant digits, or a whole number beyond 2^53) is kept as the typed text and sent as a string, with its `parameterTypes` (an export and Explain send them too).
  Writes on a writable source ask first (the statements and the estimated rows). The confirmation is enforced by the server: the first call answers `confirmation_required` with `confirmation.token`; "Run anyway" sends the same source, text, parameters and `parameterTypes` again with `confirmationToken` (the token is kept with the run it was issued for, single use, valid 5 minutes; `confirmed` is never sent to such a server). An expired or refused token answers a new question, shown with a line saying the earlier confirmation expired. A change to the text or parameters withdraws the question and the token. A server that asks without a token (an earlier build of this work) gets `confirmed: true` as before (one path, decided by whether the confirmation has a token). On a writable source the page also sends `confirmWrites: true`, which the servers of this release ignore. The released servers (before the workbench) never ask: the page then simply runs the statement. Saved-query runs go through the same flow.
  Masking: a source that has mask or drop rules carries `masking` (`strict`, `results`, `off`; absent means no badge): a badge next to Read-only ("Masked: strict", "Masked: results only", "Masking off") with a plain-words tooltip, and a line in the Access tab. The Access tab of a read-only source says first that the server refuses writes whatever the account may do. A refusal of the mask or allowed-objects checks (`masked_column`, `object_not_allowed`) or a message saying the checks cannot follow the query gets a one-line hint (rewrite the query simpler, or ask an administrator) under the title; the server's message stays.
  Redis keys written into a command (Insert name, the starter queries) are bare when plain and otherwise in double quotes with backslash escapes (`\\`, `\"`, `\n`, `\r`, `\t`, `\xHH` for other control characters), as redis-cli reads them; single quotes are never used.
- **Saved** and **History** (left pane, collapsible; their state is kept):
  - Saved queries come from the server when it has a store (`capabilities.savedQueries`), else from this browser (private
    ones only). A saved query is for one source or for any source of its language, private or shared (shared needs
    `capabilities.manageSavedQueries`). The list shows the active source's language, searches by name, filters Mine /
    Shared / All (server store only), is paged (20, 50 or 100) and ends with the source's templates under "Templates".
    Open (a tab that already has it is shown instead), Rename, Edit details, Delete (asks first), Share / Stop sharing.
    Save on a tab opened from a saved query updates it with the version it was read at; a newer version on the server asks
    (Overwrite, or Save as a new query); a deleted one offers Save as a new query. Save on any other tab and Save as open a
    form (name, description, "Available for", "Shared").
  - History is the last 200 runs of each source in this browser (a query longer than 20,000 characters is cut and marked, and
    cannot be run again from the list; the history of all sources together is kept to about 1 MB, oldest first; when the browser's
    storage is full the page says so once, with a Clear history action): the first line, when, how long, how many rows and how it
    ended. Running the same text again right after updates that entry; the same text after another query adds a new one.
    Open in a new tab, Insert into the editor, Run again, Copy, Remove; Clear history asks first.
- **Phones**: three tabs (Objects, Query, Results); the tree, Saved and History are in Objects.
- Texts in the Console's 11 languages, in `src/messages.<lang>.ts` (English is the source; `messages.test.ts` checks every
  key, the placeholders and the plural forms of each language).

## What it needs from the server

The page reads `GET /sources`: each source carries `kind`, `terms`, `maxRows` and `capabilities`. Every capability is optional;
a server that sends none is an older server and the page falls back to what it had before.

| Capability | The page uses it for | Without it |
|---|---|---|
| `objects` | the object tree (`/objects`) | the schema list (`/schema`) with its filter |
| `describe` | fields under an object, the describe panel | no fields, no Describe |
| `browse` (`page` or `cursor`), `browseSort` | object tabs (paged, or Previous/Next), sorting | no Open |
| `count` | the Count action | no Count |
| `explain` | Explain (and Alt+X) | no Explain |
| `cancel` (`database` or `request`) | Cancel says "Cancel" or "Stop waiting" | `request` (Stop waiting) |
| `multipleResults` | one sub-tab per result set | the first result set |
| `parameters` | the parameters panel (SQL on older servers too) | none, except SQL |
| `export` | the Export menu | none |
| `savedQueries` | saved queries on the server (`/saved-queries`) | saved queries in this browser |
| `manageSavedQueries` | "Shared", Share, changing shared queries | private queries only |
| `relations` | the Diagram action and tab | no Diagram |
| `access` | the Access action, tab and the summary line under the source | no Access |

The store is the server's when ANY source reports `savedQueries`; a shared query is written only with `data:manage`.
Routes used: `/sources`, `/schema`, `/objects`, `/objects/describe`, `/objects/browse`, `/objects/count`, `/execute`,
`/explain`, `/cancel`, `/export`, `/relations`, `/access`, `/saved-queries` (all under `/api/qcli/data-explorer`).

## Diagram

A **Diagram** tab (source capability `relations`, `GET /api/qcli/data-explorer/relations`) draws the objects of a source as
boxes and its foreign keys as lines. Open it from the tree header, from "Show in diagram" in an object's "..." menu (the
box is selected and centred) or with Alt+G; there is one tab per source and schema filter.

- **Boxes**: label (the schema in small text when the source has several), a `view` badge, key fields first (PK, FK, UQ marks), type muted.
  "Show fields: All | Keys only | None"; at most 12 fields until the box's "+N more" is clicked.
- **Lines**: they join the exact field rows (the box's header when the row is hidden), crow's foot at the referencing end, a bar at the
  referenced one, dashed when the foreign key column can be empty; the tooltip holds the constraint name and the ON DELETE/UPDATE rules.
  A reference to its own object is a loop.
- **Layout** (`src/relations/layout.ts`, pure, no library, deterministic): layers (the referenced object left of the referencing one),
  cycles broken by reversing the edge that closes them, a virtual node per layer a long edge crosses (so its line runs between boxes),
  barycenter sweeps, rows aligned by weighted isotonic regression, a lane per vertical run (lines leaving one row share it), groups
  that do not touch packed in a grid and objects with no relation at the end. A dragged box makes its lines route again (`route.ts`).
- **View**: SVG, one group is transformed for pan and zoom (drag the background, wheel or trackpad, Ctrl+wheel or pinch, + / - / Fit / 100%),
  a minimap while the diagram does not fit. Click selects (the rest is dimmed), double click or Enter opens the object tab, drag moves a box
  (kept per user, source and schema in local storage; "Reset layout" clears), search dims what does not match, hover a line to light both rows.
- **Export**: SVG and PNG (2x) of the whole diagram, the current theme's colours written in (`<source>-diagram.svg|png`).
- **Keyboard**: boxes are a roving tab stop; arrows move to the nearest box that way, Enter opens, Escape clears, + - 0 1 zoom and fit. The **List** view
  shows the same relations as a paged, searchable table.
- A truncated answer (the server holds the first 200 objects) says so, with the source's total, and offers a search of the whole source.

## Access

An **Access** tab (capability `access`, `GET /access`, Alt+A, the tree header, or the one-line summary under a source's badges:
"Connects as app_ro · reads some · no writes", in a warning tone for a superuser or when the account can change a read-only source)
shows the account, a superuser badge, host and database, the server, four badges (Read, Write, DDL, Admin: all, some, none, unknown) with
their legend, the two layers (the source's own read-only setting against what the account may do) with the server's notes, the roles and raw
grants (read-only code view and Copy; only when the server sends them, that is with `data:manage`) and the per-object privileges, paged
and searched by the server with page and search in the URL. Refresh sends `refresh=true`. Redis lists its ACL rules as grants and has no per-object
rows; SQLite explains file rights.

## URL parameters

The link is read once, when the page opens (`source`, `tab`, `query`, `object` are an intent: a source the server does not
have gives one notice and is dropped); afterwards the URL only follows the page (`source` and `tab`), it is never read back.

| Parameter | Meaning |
|---|---|
| `source` | the active source (`?source=pg`) |
| `tab` | the active tab's id |
| `query` | with `source`: opens that text in a new tab (it is not run); removed once read |
| `object` | with `source`: opens that object's tab if the server lists it (a query tab with its starter query when the source cannot browse); removed once read |
| `objectsq`, `objectspage`, `objectssize` | the tree's search and page |
| `savedpage`, `savedsize` | the Saved list's page and page size |
| `historypage`, `historysize` | the History list's page and page size |
| `browse-<tab>-page`, `browse-<tab>-size` | the rows of an object tab (each tab has its own page) |
| `rows-<tab>-page`, `rows-<tab>-size` | the rows of a result (each tab has its own page) |

## What is kept in the browser

All keys start with `qodalis-console.data-explorer.`. Anything unreadable (corrupt JSON, blocked storage) is ignored: the page
opens with one empty tab.

| Key | Holds |
|---|---|
| `tabs.<server>.<userId>` | the tabs with their text, parameters, title, saved query id, when each changed (`updatedAt`) and the last 50 closed ids; the last active tab is a hint only (never results). A save is merged with what another window stored: its new tabs stay, the newer copy of a tab wins; the `storage` event brings them into the open page. A window's own active tab is in session storage |
| `history.<server>.<userId>.<source>` | the last 200 runs of the source (text cut at 20,000 characters; about 1 MB for all sources) |
| `saved.<server>.<userId>` | the saved queries when the server has no store |
| `layout` | the left pane's width and state, the editor's height, the Saved and History sections open or not |
| `parameters.<server>.<userId>` | the typed parameters last used with a query text of a source |

Everything above stays in this browser until it is removed (a query text, its history entry and the values typed for it, so a literal secret in a statement stays too): Clear history removes the history, and the browser's site data removes all of it. There is no retention period.

## Shortcuts

`Mod` is Cmd on a Mac and Ctrl elsewhere. `?` (or the keyboard button in the tab strip) shows the list; a shortcut the page
cannot do right now (no Explain for a source that cannot, no Run on an object tab) is not in it. No shortcut takes a key
that Chrome, Firefox or Safari keep on macOS, Windows or Linux (tabs, address bar, find, zoom, the menus of Firefox and Chrome
on Windows, Alt+D, Alt+1 to 9 on Linux ...), except Mod+S, which saves the query instead of the page (`shortcuts.test.tsx`
lists the audited keys). The diagram's keys are plain keys that work only while the diagram has the focus and never with
Ctrl, Cmd or Alt: `0` or `F` fit everything, `1` zoom 100%, `+` and `-` zoom. The Alt shortcuts are off while an editable element (the editor, a box) has the
focus, because Option types characters (`{`, `[`, `|`) on many Mac layouts; elsewhere they match the physical key. Escape
cancels a run, but in a filter or search box it clears the box instead.

| Keys | Does |
|---|---|
| Mod+Enter | run the selection, else everything (the editor handles it when focused) |
| Mod+Shift+Enter | run the statement under the cursor |
| Escape | cancel the running query of the tab (not when a menu or dialog took the key) |
| Mod+S | save (the browser's own dialog is prevented) |
| Alt+N | new tab |
| Alt+G | open the relations diagram of the source (when it has relations) |
| Alt+A | open the access tab of the source (when it reports access) |
| Alt+W | close the tab (asks first when its text changed) |
| Alt+Shift+1 to Alt+Shift+9 | go to that tab |
| Mod+Shift+F | format the query |
| Alt+X | explain the query (only with `capabilities.explain`) |
| ? | show the shortcuts (not while typing in a field) |

```bash
npm run build -w modules/data-explorer   # dist/extension.js, dist/extension.css
npx vitest run modules/data-explorer     # the module's tests
```

The build is exactly these two files (the code editor, imported lazily, is bundled into `extension.js`): the servers
copy and serve `dist/` from the npm package, from the plugin store (which records only these two files) or, in a
workspace checkout, a sibling `../qodalis-console/modules/data-explorer/dist` (`../cli-server-dashboard/modules/data-explorer/dist` before the folder is renamed).
The editor needs the CodeMirror packages listed in `devDependencies` (the kit's editor imports them, including `@codemirror/search`).

## Browser end-to-end tests

`e2e/` has 105 Playwright tests in 14 files that drive the real page in headless Chromium against a live server (clipped columns, menus that close by themselves, controls under other controls, a search lost after a source switch, contrast of every text in both themes). They are not part of `npx vitest` or `tsc -b`, they are not in CI, they cover Chromium only, and no dependency was added for them: run them with a Playwright installed anywhere else.

```bash
mkdir -p /tmp/de-e2e && cd /tmp/de-e2e && npm init -y && npm i @playwright/test@1.64.1 && npx playwright install chromium   # once
NODE_PATH=/tmp/de-e2e/node_modules E2E_STATE=/tmp/de-e2e/state.json E2E_OUTPUT=/tmp/de-e2e/results \
  npx playwright test -c <repo>/modules/data-explorer/e2e/playwright.config.ts [04-run]
```

They expect a server with the sources `demo-sqlite` (read-only), `demo-postgres`, `demo-mysql`, `demo-mongo`, `demo-redis` and `demo-elasticsearch` (at `E2E_BASE_URL`, default `http://localhost:18147`, user `root`), write only objects that start with `it_e2e_` and remove them at the end of each spec. The folder's `README.md` has the variables, the sources and the spec list.
