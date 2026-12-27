# Data explorer: browser end-to-end specs

Playwright specs (`*.e2e.ts`) that drive the real page in headless Chromium against a live server. They find what the
unit tests (jsdom, no layout) cannot: clipped columns, menus that close by themselves, controls under other controls,
text that is hard to read, a search that is lost after a source switch.

The repo has no browser test setup and none is added: nothing here is a dependency, `npx vitest`, `tsc -b` and
`npm run lint` do not run these specs (the names do not match vitest's, `tsc -b` includes `src` only, and ESLint only
reads them). Run them with a Playwright installed anywhere else.

## Run

```bash
mkdir -p /tmp/de-e2e && cd /tmp/de-e2e
npm init -y && npm i @playwright/test@1.64.1 && npx playwright install chromium   # once
NODE_PATH=/tmp/de-e2e/node_modules E2E_STATE=/tmp/de-e2e/state.json E2E_OUTPUT=/tmp/de-e2e/results \
  npx playwright test -c <repo>/modules/data-explorer/e2e/playwright.config.ts
# one spec: ... playwright test -c <config> 04-run
```

`NODE_PATH` lets the specs (which live in the repo) find the Playwright installed outside it.

| Variable | Default | Meaning |
|---|---|---|
| `E2E_BASE_URL` | `http://localhost:18147` (a local demo server) | the server (the page is at `<base>/qcli/admin/x/data-explorer`) |
| `E2E_USER`, `E2E_PASSWORD` | `root`, `admin` | sign-in (generic defaults for a demo server, never real credentials) |
| `E2E_STATE` | `e2e-state.json` | where the signed-in session is kept for the specs |
| `E2E_OUTPUT` | `test-results` | failure screenshots |
| `E2E_SHOTS` | `shots/` next to the specs (git-ignored) | screenshots of the main states in both themes (`14-themes`) |

## The server it expects

Sources `demo-sqlite` (read-only), `demo-postgres` (with `customers` of 250 rows, `order items`, the view `paid_orders` and
`sales.orders`), `demo-mysql`, `demo-mongo`, `demo-redis`, `demo-elasticsearch` (the last four writable), as a demo server set up for
these specs has them. The specs write only objects that start with `it_e2e_` (tables, keys `it_e2e:*`, saved queries) and
remove them at the end of each spec, also when it fails; `global-teardown.ts` sweeps what a crashed run left.
The specs run one after the other (`workers: 1`): they share the databases.

## Specs

| File | Covers |
|---|---|
| `01-signin` | sign-in, a wrong password, the page loading, a link naming a missing source |
| `02-tree` | schema groups, every source kind, object menus, Count/Describe/Copy/Insert, search, keyboard |
| `03-browse` | an object tab: sort, paging, page size, column widths, Redis and Mongo, restore after reload |
| `04-run` | Run, several result sets, Run statement, selection, Explain, Format (MySQL `\'`), Cancel, Escape |
| `05-parameters` | Form, Raw, Preview in step, `@name` and `:name`, 64-bit and 20-digit numbers, alignment |
| `06-writes` | the question, the statement shown, "Run anyway", withdrawing it, MySQL, read-only SQLite |
| `07-results` | column resize, selection, record panel, copy as CSV (formulas), export, filter, sort, chart, plan |
| `08-saved-history` | history (run again, search, remove, clear), saved queries (save, rename, run, delete) |
| `09-sources` | MongoDB find and count, Redis keys with spaces and quotes and a big list, Elasticsearch search, aggregations, export |
| `10-diagram-access` | the diagram (keys, selection, filters, export SVG and PNG) and the Access tab |
| `11-shortcuts` | every shortcut of the sheet, and none that a browser keeps |
| `12-tabs` | several tabs, rename, close, overflow, the 20 tab limit, restore |
| `13-responsive` | 390x844 and 1024x700: no sideways scroll, no overlap, nothing covered |
| `14-themes` | light and dark: screenshots of the main states and a contrast check of every text |
