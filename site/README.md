# Qodalis Console site

The documentation site of Qodalis Console, published at https://console.qodalis.com: a home page and a docs area with a
sidebar. It is a standalone Angular 22 app with its own `package.json` and `package-lock.json`; it is not part of the
root `workspaces`, so the Console's own `npm ci` does not touch it.

```bash
cd site
npm install
npm start          # dev server on http://localhost:4310 (generates the flows examples first)
npm run build      # production build + static pages into site/dist
npm run check-i18n # translations: same keys in every language, every used key exists
```

`npm run build` runs, in order: `tools/check-i18n.mjs`, `tools/build-page-translations.mjs`, `tools/build-flows-examples.js`, `ng build`, and
`scripts/generate-static-routes.mjs`, which writes a real `index.html` per route (title, description, canonical and Open
Graph tags), `404.html` and `sitemap.xml` into `dist/`. `static/CNAME` (`console.qodalis.com`) and `static/.nojekyll`
end up in the root of `dist/`.

## Layout

- `src/app`: the shell (header, footer, language picker, theme), the home page (`pages/home`) and the docs
  (`pages/docs`, one module per section under `pages/docs/pages`). `data/navigation.ts` is the sidebar and also the
  list of routes for the static pages.
- `src/assets/i18n/<lang>.json`: texts of the shell, the home page, the sidebar and the page titles and introductions,
  in 11 languages (`en`, `de`, `es`, `fr`, `it`, `ja`, `ko`, `pt`, `ro`, `ru`, `zh`). The body of most docs pages is
  English only.
- `content/flows-examples/*.yaml`: the canonical flow and job examples. `tools/build-flows-examples.js` turns them into
  `src/app/data/flows-examples.generated.ts` (git-ignored); the flows pages show them with `<docs-flow-example>`.
- `src/assets/console`, `src/assets/guide`, `src/assets/screenshots`: the screenshots.

## Translating a page body

The shell (menu, sidebar, titles, introductions) is translated through `src/assets/i18n/<lang>.json`. The **body** of a
docs page is an Angular template, `<name>.component.html` next to its component, and is English. A body is translated
as a whole page, never sentence by sentence:

1. Copy `<name>.component.html` to `<name>.component.<lang>.html` (`lang` is one of `es de fr it ja ko pt ro ru zh`)
   and translate the text. Everything an Angular template can do stays available: `routerLink`, `fragment`,
   `<docs-flow-example>`, the `translate` pipe, `ngNonBindable`, the `.code-block` copy buttons.
2. Make its **first line** `<!-- source: <hash> -->`, where the hash is the first 16 hex characters of the sha256 of
   the English file's bytes: `shasum -a 256 <name>.component.html | cut -c1-16`. It records which English version the
   translation follows.
3. Run `npm run check-i18n`.

Do not translate: heading ids (`<h2 id="...">`), anything inside `<pre>` (code, commands, output), the text of a
`.code-label` (the file name or language, which also selects the highlighting), link targets (`routerLink`, `fragment`,
`href`), image names (`src`) or the attributes of `<docs-flow-example>`. Alt texts, captions and link texts are
translated.

How it works: `tools/build-page-translations.mjs` (run by `prestart` and `prebuild`) finds the translated files and
writes, git-ignored, one small standalone component per file and the registry `page-translations.generated.ts`
(selector of the English component -> language -> lazy import), so every translated body is its own chunk. The docs
shell (`pages/docs/docs.component.ts`) shows the translated body instead of the English one when the reader's language
has one, also when the language changes without a reload, and keeps links to `#sections`, the page title and the
"On this page" list working. A language without a translation of that page gets the English body whole and one quiet
line above it (`ui.untranslated`); the English body is never mixed into a translated one.

What `check-i18n` enforces for every translated body: the same sequence of heading ids (`h2`, `h3`), byte-identical
`<pre>` blocks and code labels, the same links and images (`routerLink`, `fragment`, `href`, `src`), the same
`<docs-flow-example>` attributes and the same number of `<table>` and `<tr>`; a missing or malformed `source:` line
fails the build. A `source:` hash that no longer matches the English file only **warns** ("stale: translated from an
earlier English version") and lists the pages, so a change of the English text is a to-do for translators, not a broken
build; update the translation, then the hash. The check also prints how many pages each language has.

The CLI site (`apps/docs` of web-cli) uses the same Angular setup and can adopt the same three pieces: the file naming
(`<name>.component.<lang>.html` with the `source:` line), the generator and the check (plus the small shell logic).

## Search and "On this page"

The search is client-side, with no service. `tools/build-search-index.mjs` (run by `prestart` and `prebuild`) reads the
page templates and writes, git-ignored, `src/assets/search/en.json` (every page) and `<lang>.json` (only the pages with
a translated body in that language; the browser merges it over the English one). Per page and per `h2`/`h3` section it
keeps the route, the fragment, the titles and the plain text (no `<pre>` code). The shell fetches the index on first
open (`services/search.service.ts`, `search/search.component.*`): `/` or Ctrl/Cmd+K opens it, from the top bar or the
phone drawer too. Every word must match (a word of the page, the beginning of one for the last word and for words of
three letters or more); accents and case are ignored; title beats heading beats text. "On this page" is built by the
docs shell from the `h2[id]` and `h3[id]` that are on screen, so a new heading needs an `id` to appear in both.

## Relation to the Qodalis CLI site

The structure, look and behaviour copy https://cli.qodalis.com (the `apps/docs` app of the `web-cli` repository). The
sections System, Connections, Secrets, Reports, Flows, Tasks, Jobs, Events, Cache and The Console moved here from that
site with the same URL paths (`/docs/flows/overview`, ...); the other pages stay there. A link in a moved page to a
page that did not move is an absolute `https://cli.qodalis.com/docs/...` link. The site does not embed the terminal
and depends on no `@qodalis/*` package.

## Publishing

`.github/workflows/site.yml` builds the site on pull requests and pushes to `develop` that touch `site/**`, and on a
push to `main` (or a manual run) publishes `site/dist` to the `gh-pages` branch with `peaceiris/actions-gh-pages`.
GitHub Pages must serve that branch with the custom domain `console.qodalis.com` (DNS: a CNAME to
`qodalis-solutions.github.io`).

## Screenshots

`tools/screenshots.mjs` takes every picture of the docs (`src/assets/console`, `src/assets/guide`, `src/assets/screenshots`; WebP,
1440x900 at 2x, dark, each under about 400 KB) from the **Node demo of server-node on Console 3.4.0**, with demo data it seeds itself
through the server's REST API (`tools/screenshots-seed.mjs`: alice, bob and carol at example.com, the site "Garden Studio" at
`/garden-studio`, ...). The pictures are listed in `tools/screenshots.mjs` itself, one entry per
file name. Seeding looks things up before it creates them, so the script can run again on the same demo.

```bash
cd site
npm run screenshots                       # every picture (QD_URL, QD_USER, QD_PASSWORD; ONLY=audit,logs for some)
node tools/screenshots.mjs --check        # no browser: every <img src="assets/..."> of src/app has a file
node tools/screenshots.mjs --prepare      # once on a fresh demo, before its restart (see below)
```

It needs Playwright (found next to the Console checkout, or `PLAYWRIGHT_PATH=<folder>`) and uses the system Chrome when no Playwright
browser is downloaded. `QD_SHOT_DEBUG=<folder>` writes a screenshot of the page of a picture that failed. The Docker page needs a Docker
daemon the demo does not have, so `console/docker.webp` is taken with `ONLY=docker` (start the demo with `QD_DOCKER_ENDPOINT=unix:///var/run/docker.sock` and two containers named `garden-web` and `garden-cache`; skipped when no daemon is reachable).

### Start the demo (no Docker)

A clean checkout of `server-node` at `develop` (the version of the Console to photograph), then what `demo/Dockerfile` does, with npm:

```bash
cd server-node
npm install && npm rebuild better-sqlite3 node-pty esbuild
(cd packages/abstractions && npx tsc)
(cd plugins/site && npm install --omit=dev --no-save ../../packages/abstractions && node scripts/pack-themes.js)
mkdir -p node_modules/@qodalis && ln -sfn ../../plugins/site/node_modules/@qodalis/site-engine node_modules/@qodalis/site-engine
# the Console pages of the plugins, from npm (the released product): install the modules in a scratch folder and copy their dist
mkdir /tmp/qd-modules && cd /tmp/qd-modules && npm init -y >/dev/null
npm i @qodalis/console-module-{audit,content,data-explorer,databases,docker,filesystem,flows,jobs,messaging,reports,site,tasks,tokens,users,weather}@3.4.0
cd -; for m in audit content data-explorer databases docker filesystem flows jobs messaging reports site tasks weather; do
  rm -rf plugins/$m/console && cp -R /tmp/qd-modules/node_modules/@qodalis/console-module-$m/dist plugins/$m/console; done
# the users plugin carries two pages: API tokens in console/, Users and Account in console-users/
rm -rf plugins/users/console plugins/users/console-users
cp -R /tmp/qd-modules/node_modules/@qodalis/console-module-tokens/dist plugins/users/console
cp -R /tmp/qd-modules/node_modules/@qodalis/console-module-users/dist plugins/users/console-users
# every plugin, one tsc at a time, in the order of demo/Dockerfile (plugins/admin: npm install first, its copy-console takes the Console from npm; plugins/aws: npm install first)
for p in plugins/*/; do (cd $p && [ -f tsconfig.json ] && npx tsc); done   # then `cd plugins/admin && npm install && node scripts/copy-console.js && npx tsc`
npx tsc                                    # the server itself
(cd demo && npm install)
for d in plugins/*/; do n=$(basename $d); [ -e node_modules/@qodalis/server-plugin-$n ] || ln -sfn ../../plugins/$n node_modules/@qodalis/server-plugin-$n; done
```

Run it from `demo/` with tsx (the compiled `demo/dist` looks for its flows and reports folders in another place). The Plugin store's
install dialog needs a plugin that is *not* in the demo, so the demo has a switch to leave the weather plugin out
(`if (process.env.QD_DEMO_NO_WEATHER !== '1') builder.addPlugin(weatherPluginEntry);` in `demo/src/index.ts`, a local edit):

```bash
cd demo
export PORT=8047 QD_DATA_DIR=/tmp/qd-shots/qd-data QD_DEMO_DB=/tmp/qd-shots/demo.sqlite QD_DEMO_CONFIG=/tmp/qd-shots/config.json \
       QD_DEMO_FILES=/tmp/qd-shots/files.json QD_DEMO_NO_WEATHER=1 QD_DEMO_EVENTS=database \
       QD_GITHUB_CLIENT_ID=dummy-client-id QD_GITHUB_CLIENT_SECRET=dummy-client-secret QD_PUBLIC_URL=http://localhost:8047
node_modules/.bin/tsx src/index.ts         # http://localhost:8047/qd/admin, sign in root / root
```

- The dummy GitHub client id and secret only make the sign-in page show "Continue with GitHub" (the identity-github plugin); nobody can sign in with them.
- `QD_DEMO_EVENTS=database` keeps the events in the demo database, so several copies of the server see each other: the System page picture
  shows three copies. Start two more with the same `QD_DEMO_DB`, `QD_DEMO_EVENTS=database` and `QD_DEMO_NO_WEATHER=1`, other ports and data folders
  (a copy of the first one's `server-plugins` folder, so the plugins match), and a made-up host name each (the real one would show in the picture):
  `NODE_OPTIONS="--require ./hostname.js" QD_HOSTNAME=garden-web-2 PORT=8051 ...` with a `hostname.js` of `require('os').hostname = () => process.env.QD_HOSTNAME;`
  (the first copy `garden-web-1`).
- **Two passes on a fresh demo.** Run `node tools/screenshots.mjs --prepare` (it installs the store plugin `users-postgres`, which has a setup wizard,
  and an expired secret, both of which only show after a restart), restart the first copy (and the others), then run `npm run screenshots`. The store
  install needs the network (plugins.qodalis.com and npm).
- Check nothing else listens on the port first (`lsof -ti:8047`), and kill the demo processes when you are done.
