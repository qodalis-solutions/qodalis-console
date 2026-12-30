# @qodalis/console-module-site

The Site page of Qodalis Console (the web interface of a Qodalis server), a [Console extension](../../docs/extensions.md)
built with the kit: the admin UI of the site builder. The servers' site plugins (Node `@qodalis/server-plugin-site`,
Python `qodalis-server-plugin-site`, .NET `Qodalis.Server.Plugin.Site`) embed its build and register it (id `site`,
group `content`, permission `site:read`). The contract between the page and the plugins is
`web-cli/docs/superpowers/specs/2026-12-30-site-builder-design.md` (the admin API under `/api/v1/qd/site`). The rendering engine
`@qodalis/site-engine` is bundled into `extension.js` (preview, theme tab, and publishing on servers that cannot render).

Routes below the page: `/` the sites; `/<site>` one site with the tab in `?tab=` (`pages`, `menus`, `media`, `forms`, `theme`,
`versions`, `redirects`, `settings`); `/<site>/pages/<page>` the editor.

- **Pages**: the page tree with state badges, add (pick a template), rename, move, duplicate, delete, publish / unpublish, "Publish site".
- **Editor**: outline with the block library (drag to reorder and nest, duplicate, delete, hide per device), a live preview
  (`<iframe sandbox="allow-same-origin" srcdoc>`: click a block to select it; widths 390, 820 and full), the selected block's form
  generated from the catalogue (or the page's: title, slug, layout, SEO), undo / redo, copy / paste (also between pages),
  Save with the revision check (409: Reload or Keep my edits), a leave guard, revisions, "Save and publish".
- **Menus**, **Media** (upload with required alt text), **Forms** and their submissions, **Theme** (live preview, contrast warnings),
  **Versions** (activate, export, delete), **Redirects**, **Settings**.
- **Publishing**: `POST /sites/{id}/publish` when `GET /info` says `render: 'server'`; otherwise bundle → `buildSite` → upload
  (`src/publish.ts`; a 409 `stale` is retried once).

Permissions: `site:read`, `site:edit`, `site:publish`, `site:design`, `site:forms`, `site:admin`; actions without the permission are hidden.

Code layout: `src/api.ts` (typed client), `src/editor/` (pure document model, history, clipboard, draft, issues and the editor
components), `src/publish.ts`, `src/*View.ts` (view models per tab), `src/pickers/` (media, link and form pickers),
`src/test/` (a stateful fake site server for the tests).

```bash
npm run build -w modules/site   # dist/extension.js + extension.css
```
