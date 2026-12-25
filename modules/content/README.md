# @qodalis/console-module-content

The Content page of Qodalis Console (the web interface of a Qodalis server), a [Console extension](../../docs/extensions.md)
built with the kit. The servers' content plugins (Node `@qodalis/cli-server-plugin-content`, Python
`qodalis-cli-server-plugin-content`, .NET `Qodalis.Cli.Plugin.Content`) embed its build and register it (id `content`,
group `content`, permission `content:read`). The contract between the page and the plugins is
`web-cli/docs/superpowers/specs/2026-12-14-content-plugin-design.md` (the admin API under `/api/v1/qcli/content`).

Tabs (`?tab=`), each shown only with its permission; the editor opens in the page with `?article=<id>` (`new` for a new one):

- **Articles** (`content:read`): the list with filters kept in the URL (`?status=`, `?kind=`, `?language=`, `?category=`,
  `?tag=`, `?source=`, `?q=`, `?sort=`), paged by the server. Tick rows for bulk actions: Publish (`content:publish`),
  Hide, Archive, Back to draft (`content:write`), Delete (`content:admin`, asks).
- **Editor**: title, slug (made from the title when empty), kind (article or news link), excerpt, the markdown body with
  Write, Preview and Side by side views (the preview renders no raw HTML and no images from other hosts), the news link's
  address, status with a publish time for `scheduled`, comments mode, language, authors, cover, categories (tree),
  tags, taxonomies (key and values rows) and the SEO fields. Saving sends the revision the edit started from; a 409
  stale revision shows **Reload** (drops the edits) and **Keep my edits** (saves them on top of the latest revision), a
  409 on the slug marks the slug. **Revisions** lists them with View and Restore (`content:publish`). Without
  `content:write` the form is read-only; statuses that publish need `content:publish`.
- **Sources** (`content:sources`): the feed importer sources: add, edit, enable or disable, **Fetch now** (shows fetched,
  added and skipped, or the error), the last fetch and last error; delete needs `content:admin`. The form also edits the import options: URL patterns to skip
  (one per line), the maximum age in days, a short name with a `#rrggbb` colour (shown as a badge in the sources list and
  on imported articles), the website and the group of language variants. Save stays disabled while a field is invalid.
- **Comments** (`comments:moderate`): the queue of comments waiting for approval (`?status=` picks another status or
  `all`, `?for=<articleId>` one article's), reported ones first, bulk and per-comment Approve, Spam, Delete (asks) and
  Back to pending, with a link to the article.
- **Settings** (`content:admin`): guests, auto-approval, word filter, links per comment, guest rate limit, edit window,
  report threshold and the default comments mode.

The body editor is a plain monospace text area with the preview beside it (the Console has no shared markdown editor).

```bash
npm run build -w modules/content    # dist/extension.js + extension.css
```
