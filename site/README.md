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
