# @qodalis/console-module-filesystem

The filesystem page of Qodalis Console (the web interface of a Qodalis server), a [Console extension](../../docs/extensions.md) built with
the kit. The servers' filesystem plugins embed its build and register it (id `filesystem`, group Data, permission
`files:read`, served at `/qd/modules/filesystem`); hosts install nothing else.

- A file manager for the server's files (the Plugin media store: every plugin picks files with the kit's `FilePicker`).
  Folder tree with the server's roots (a drawer on phones), a list or a grid of thumbnails, name filter or a search
  of the subfolders, sort, type filter and hidden files; the folder, page, size, order, filter and view are in the page's
  URL (`?path=&page=&size=&sort=&dir=&q=&kind=&view=`).
- Select several rows (checkboxes, Shift for a range) to delete, move, copy or download as ZIP; rename, details (with
  "Used by"), new folder and new file; drag rows onto a folder row or a tree folder to move them (Alt copies).
  Deleting something a plugin uses lists where, with links, and needs a second confirmation.
- Upload files or whole folders (button, or drop anywhere on the page) with a row per file and a replace / keep both / skip
  choice for names that are taken. The uploads go through the Console's `fetch`, so there is a state per file, not a byte bar.
- Previews through the download route (`inline=1`): pictures (fit or 100%, SVG only as `<img>`), PDF, audio, video, Markdown
  (raw HTML dropped), text and code in the editor (read only until Edit; saving is conditional on the file's etag, a newer
  version opens a comparison), and the first KiB as hex for anything else. Pictures, sound, video and PDF are loaded whole
  (up to 100 MiB) because a request that needs the sign-in cannot be a plain media URL.
- Write actions need `files:write` and a writable root. Live: lists the folder again on `fs:changed`. Texts in the
  Console's 11 languages.

```bash
npm run build -w modules/filesystem   # dist/extension.js, dist/extension.css
```

The servers' packages copy `dist/` at build time from the npm package or, in a workspace checkout, from a sibling
`../qodalis-console/modules/filesystem/dist`.
