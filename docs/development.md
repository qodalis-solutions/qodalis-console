# Development

Commands, screenshots and how the servers pick up the Console.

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

## How the servers pick up the Console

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
