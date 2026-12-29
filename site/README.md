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

`npm run build` runs, in order: `tools/check-i18n.mjs`, `tools/build-flows-examples.js`, `ng build`, and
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
