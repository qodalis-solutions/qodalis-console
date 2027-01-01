# @qodalis/console-kit

Build pages that a plugin adds to Qodalis Console, the web interface of a Qodalis server (Node.js, .NET or Python). The kit
holds the Console's own components, its theme (CSS variables and a Tailwind preset), the texts of its components
in eleven languages, and the extension API. A page built with it looks and behaves like the Console's own pages, in
the light and dark themes and in the reader's language.

The contract between server, Console and extension is in
[docs/extensions.md](https://github.com/qodalis-solutions/qodalis-console/blob/main/docs/extensions.md).

## How an extension works

1. The plugin registers the page on the server: `builder.addConsoleExtension({ id, title, entry, ... })` (Node),
   `cli.AddConsoleExtension(...)` (.NET), `builder.add_console_extension(...)` (Python).
2. The plugin serves `entry` (an ES module) and its stylesheet, e.g. under `/qd/<plugin>/admin/`.
3. The Console lists the page in its navigation (only for users holding its `permission`), and at `/x/<id>` it
   loads the module and calls `mount(element, context)`.

## Install

```bash
npm install @qodalis/console-kit react react-dom
npm install -D vite @vitejs/plugin-react tailwindcss@3 postcss autoprefixer
# an extension's build uses the kit's Vite plugin: import { qodalisConsoleRuntime } from '@qodalis/console-kit/vite'
```

## A page

```tsx
// src/index.tsx
import './styles.css';
import { PageHeader, defineExtension, defineMessages, useApi, useConsole, useTranslations } from '@qodalis/console-kit';

// The page's own texts: each plugin ships its messages, in as many of the Console's languages as it likes
const messages = {
    billing: defineMessages({
        en: { title: 'Billing', invoices_one: '{count} invoice', invoices_other: '{count} invoices' },
        de: { title: 'Abrechnung', invoices_one: '{count} Rechnung', invoices_other: '{count} Rechnungen' },
        ro: { title: 'Facturare', invoices_one: '{count} factură', invoices_few: '{count} facturi', invoices_other: '{count} de facturi' },
    }),
};

function Billing() {
    const { user } = useConsole();
    const api = useApi(); // JSON over the Console's session: api.get('/api/v1/qd/...')
    const { t, formatDate } = useTranslations(messages); // the Console's language, plural rules, dates
    // ...
    return <PageHeader title={t('billing.title')} subtitle={t('billing.invoices', { count: 3 })} />;
}

export default defineExtension(Billing);
```

`defineExtension` mounts a React root with the Console's context and re-renders on theme, language, path and
settings changes. Without React, export `{ mount(element, context) { ...; return cleanup; } }` yourself.

The context (`useConsole()`):

| Member | |
|---|---|
| `fetch(path, init)` | `fetch` against the server with the Console's token and JSON headers; a 401 signs the user out, unless `quiet: true` |
| `user`, `permissions`, `hasPermission(p)` | the signed-in user; wildcard-aware permission check |
| `theme`, `onThemeChange` | `light` or `dark` |
| `language`, `onLanguageChange` | the Console's language (`en`, `de`, ...) |
| `path`, `navigate(path)`, `onPathChange` | the page's own routing below `/x/<id>` |
| `onServerEvent(pattern, listener)` | server events (`databases:migration-run`, `job:*`, `*`) on the Console's socket; `useServerEvents(patterns, reload)` reloads after them |
| `onDataChanged(handler)`, `notifyDataChanged()` | "data changed" (a panel, e.g. the assistant, ran a change): `useLiveReload` / `useServerEvents` refetch on it, whatever their `filter`; `notifyDataChanged()` is true when the routed page in view subscribed, else the panel may call `reloadPage()`; the testing helper's `fakeConsole` implements both |
| `config`, `onConfigChange(listener)` | the settings of a plugin from the plugin store (below); `undefined` for built-in extensions; `useExtensionConfig()` reads them and renders again on every change |
| `notify(message, kind)`, `confirm(options)` | the Console's notices and confirm dialog |
| `openSocket(path, params)` (optional member; call it through `useOpenSocket()`) | opens a WebSocket to a server path with a single-use ticket, see below |
| `extension`, `apiBase`, `consoleVersion`, `apiVersion` | the registration, the server's URL, versions |

Hooks and helpers the Console's own pages use: `useAsync`, `usePaging`, `useQueryPaging`, `useClampPage`, `fetchAllPages`, `useStoredState`, `useQueryParams` (the
page's query string), `useLiveReload`, `ExtensionLink`/`useExtensionHref` (links below `/x/<id>`), `formatBytes`,
`shortDuration`, `tagStyle`, and the charts (`LineChart`, `ColumnChart`, `ChartCard`).

## Report charts

`Chart`, `StatBlock` and `ReportTable` draw the server's report data (`ReportChartData`, `ReportChartOptions`; the Reports
page and the Docker Overview use them), in light and dark. Besides `data`, `options`, `height`, `ariaLabel`, `initialView` and
`timeZone`, `Chart` takes two optional props; without them it behaves as before:

| Prop | Meaning |
|---|---|
| `colorOf(key, index)` | The color of a series (its `key`) or of a donut slice (the category as text); return `undefined` for the default palette color. Applies to the marks, the legend and the tooltip. |
| `onSelect(hit)` | Makes the marks selectable. `hit` is `{ seriesKey?, category, index }`: click, or Enter / Space, on a bar, a donut slice (no `seriesKey`), a line point, or a whole line / area (the nearest category on click, the last value on Enter). Marks get a pointer cursor and are keyboard reachable only with this prop. |

With `onSelect` the mark selects and the legend keeps toggling: the legend entry still shows / hides its series, and a small
arrow button next to it calls `onSelect` for that series (its last value) or slice.

## WebSockets

`const open = useOpenSocket(); const ws = await open('/ws/v1/qd/docker/exec', { container, cols, rows })` opens a
socket to a server path the way the Console opens its own: it asks a single-use ticket
(`POST /api/v1/qd/sessions/ws-ticket`, with the Console's session) and sends it as `?ticket=`; a server without
tickets (404/405) gets the socket without one. The promise resolves with the `WebSocket` as soon as it is created, so
attach `onopen`/`onmessage` then; it rejects with `SocketTicketError` (`status`, 0 when unreachable) when the ticket
cannot be had, and the token never goes into the URL. `openSocket(context, path, params)` is the same outside React.
In tests, `fakeConsole` records each socket as a `FakeSocket` in `state.sockets` (`open()`, `receive(data)`, `drop(code)`,
`messages()`, `closeCode`); `fakeConsole(id, { socketError })` makes it fail, and `fake.emit({ type, ... })` plays a server event.

## Overview cards, attention and the command palette

Registered with `widgets: ["overview"]` and/or `["palette"]`, the module also fills the Overview and the command
palette. They are mounted with the page's context; `navigate` opens the page.

```tsx
export default defineExtension(Billing, {
    overview: {
        // stat: a figure in the top row; half or full: a panel below
        cards: [{ id: 'open', size: 'stat', component: OpenInvoices }],
        // Needs attention, asked again every minute
        attention: async ctx => [{ id: 'late', level: 'warning', title: '3 invoices late', path: '/?status=late' }],
    },
    // Command palette entries, under the page's title
    palette: async ctx => [{ id: 'inv-42', label: 'Invoice 42', path: '/42' }],
});
```

With `widgets: ["config"]`, `configEditors` gives the Configuration tab of System an input for every entry with an `editor` hint
(`{ cron: CronEditor }`, a component taking `ConfigEditorProps`: `entry`, `value`, `onChange`, `disabled`, `error`).
`mountConfigEditor(Component)` makes the same mount function by hand.

With `search: "/?q="` in the registration, the palette offers "Search Billing for …" and opens `/x/<id>/?q=<text>`.

### A side panel

Registered with `widgets: ["panel"]`, `panel` adds a button to the Console's menu that opens a column beside every page (full screen on a phone). You write a component; `defineExtension` turns it into `ConsolePanelMount` (`mount(element, context, onClose)`), which the Console runs the way it runs a page: in a React root of its own (a module built for the runtime shares the Console's React, one built the old way bundles its own copy; either way the Console never renders the module's components in its tree). `useConsole()`, the kit's texts, the theme and the language work inside it; `usePageContext(value)` on your pages tells a panel what the person is looking at (`context.page()`).

```tsx
export default defineExtension(Page, {
    panel: { label: 'Assistant', labels: { de: 'Assistent' }, icon: '✨', shortcut: 'Mod+J', component: Chat, badge: async ctx => 2 },
});
```

### A count next to the menu entry

With `widgets: ["menu"]`, `menuBadge(context)` gives a number for what waits for the person (`null` or `0`: nothing is shown) and
`menuBadgeEvents` the server event patterns that make the Console ask again:

```tsx
export default defineExtension(TasksPage, {
  menuBadge: async ctx => (await (await ctx.fetch('/api/v1/qd/tasks/my-work/count')).json()).total,
  menuBadgeEvents: ['task:*', 'flow:task-*'],
});
```

The number is a small pill next to the entry in the sidebar and in the phone menu, and the link is named "Tasks, 3 waiting" for a screen
reader (`99+` above 99). The module is loaded when the Console starts, asked at once, every 30 seconds, and on a matching event (at most
every 2 seconds). It is never asked of a person without the module's `permission`, and a badge that throws or fails only leaves its number out.

## Settings of a plugin from the plugin store

A Console plugin installed from the plugin store can declare settings with defaults in its package.json, with the
server config providers' entry model (`ConsolePluginConfigEntry`):

```json
{
    "name": "@acme/console-kanban",
    "keywords": ["qodalis-console-plugin"],
    "qodalis": {
        "kind": "console",
        "extension": { "js": "dist/extension.js", "css": "dist/extension.css" },
        "config": {
            "entries": [
                { "key": "refreshSeconds", "label": "Refresh every", "description": "Seconds between reloads", "type": "number", "default": 30, "validation": { "min": 5, "max": 3600 } },
                { "key": "columns", "label": "Columns", "type": "string[]", "default": ["name", "status"] },
                { "key": "mode", "type": "enum", "default": "compact", "validation": { "options": ["compact", "full"] } }
            ]
        }
    }
}
```

- `kind: "console"`, the keyword `qodalis-console-plugin` and `qodalis.consoleApi` are the manifest's forms since the
  rename to Qodalis Console; the old ones (`kind: "dashboard"`, `qodalis-dashboard-plugin`, `qodalis.dashboardApi`) are
  accepted for good.
- Types: `string`, `number`, `boolean`, `string[]`, `enum`, `json`, `duration` (`30s`, `15m`; min/max in
  milliseconds), `url`. No `secret`: the plugin runs in the browser and cannot keep one; the plugin store rejects a
  version declaring one. Rules: `min`, `max` (value, length, items), `pattern`, `options`, `required`.
- Keys `^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$`, at most 50 entries, each default valid under its own rules, at most 32 KB of
  JSON; the plugin store rejects a version otherwise.
- The install dialog shows the settings with their defaults to change; afterwards they are the section `<id>` of the
  `console-plugins` provider on the Configuration tab of System (`/system/config?provider=console-plugins&section=<id>`) and
  `config set console-plugins.<id>.<key> <value>` in the CLI. An update keeps the values the new version still
  accepts and resets the others to its defaults.

The plugin reads the stored values over the defaults, by key. The Console reads them before it mounts the page (and
its Overview cards), and again on each change, live:

```tsx
import { defineExtension, useExtensionConfig } from '@qodalis/console-kit';

interface KanbanSettings { refreshSeconds: number; columns: string[]; mode: 'compact' | 'full' }

function Kanban() {
    const config = useExtensionConfig<KanbanSettings>(); // renders again when someone saves new values
    const seconds = config?.refreshSeconds ?? 30;          // keep the package.json defaults as fallbacks
    // ...
}

export default defineExtension(Kanban);
```

Without React: `context.config` on mount and `context.onConfigChange(values => ...)` (returns the unsubscribe; absent
on Consoles before settings, so call it as `context.onConfigChange?.(...)`).

- Built-in extensions (the server's own modules) get `config: undefined`.
- When the Console cannot read the settings, the plugin still mounts, with `config: {}`, and the user sees a notice:
  fall back to your defaults for every key (`config.x ?? default`), as above.

## Forms: a Save that is disabled while the form is invalid

Every form of the Console uses the kit's form layer, so Save is disabled until the values are valid and says why.

```tsx
import { FormDialog, FormField, httpUrl, minLength, required, useForm } from '@qodalis/console-kit';

function AddSource({ onClose }: { onClose: () => void }) {
  const api = useApi();
  const form = useForm({
    initial: { name: '', feedUrl: '', interval: '60' },
    rules: { name: [required(), minLength(2)], feedUrl: [required(), httpUrl()], interval: integer({ min: 1 }) },
  });
  return (
    <FormDialog
      title="Add a source" form={form} onClose={onClose} submitLabel="Save"
      labels={{ name: 'Name', feedUrl: 'Feed address', interval: 'Interval' }}
      onSubmit={async v => { await api.post('/sources', v); onClose(); }}
    >
      <FormField form={form} name="name" label="Name" required>{p => <input {...p} className="…" />}</FormField>
      <FormField form={form} name="feedUrl" label="Feed address" required>{p => <input {...p} className="…" />}</FormField>
      <FormField form={form} name="interval" label="Interval (minutes)">{p => <input {...p} inputMode="numeric" className="…" />}</FormField>
    </FormDialog>
  );
}
```

- **`useForm({ initial, rules, validate? })`**: values, `errors`, `valid`, `invalidFields`, `dirty`, `touched`, `submitted`, `saving`,
  `reset(next?)`, `field(name)` (the props of an input: `id`, `value`, `onChange` taking an event or a value, `onBlur`,
  `aria-invalid`, `aria-describedby`), and `handleSubmit(save)` for the `<form onSubmit>`. `rules` are per field (a rule or a
  list, the first problem wins); `validate(values)` returns cross-field problems by field name.
- **Rules**: `required()`, `checked()`, `minLength(n)`, `maxLength(n)`, `pattern(regex, message?)`, `httpUrl()`, `email()`,
  `integer({ min, max })`, `number({ min, max })`, `json()` and `custom((value, values) => message | null)`. Every rule except
  `required` and `checked` accepts a blank value, so optional fields stay valid when empty. A rule returns a built-in message
  (translated in the 11 languages of the kit) or your own text.
- **`FormField`** ties the label to the input (`htmlFor`), shows the hint, and shows the error under the input once the field
  is touched, after a save attempt, or when the server refused it (`role="alert"`, `aria-invalid`, `aria-describedby`).
- **`SubmitButton`** (`form`, `labels`, `requireDirty?`, `disabled?`) is disabled while the form is invalid or saving, and
  tells why as its tooltip and to screen readers ("Fill in: Name · Fix: Feed address"; `labels` name the fields).
- **`FormDialog`** is a `Modal` with the form, Cancel and the `SubmitButton`; `onSubmit` runs when valid, the dialog closes
  when you call `onClose`.
- **Server errors**: a 400/409/422 `{ error, field }` from the save is shown under the field it names (`terms.countries`
  belongs to `terms`) until that field changes, and does not make the form invalid; any other failure is `form.submitError`
  (shown by `FormDialog`). `form.applyServerError(error)` does the same by hand and returns whether a field took it.
- A form that is not in a dialog: `<form id={form.formId} onSubmit={form.handleSubmit(save)} noValidate>` and a
  `SubmitButton` anywhere (it uses the `form` attribute).

## Code editor

`CodeEditor` edits SQL, MongoDB shell-like queries, Redis commands, HTTP requests (an Elasticsearch request line plus a JSON
body), JSON, YAML and plain text in CodeMirror 6: line numbers, history, bracket closing, two-space Tab, find and replace (Ctrl/⌘+F, in the
Console's language), comment toggle (Ctrl/⌘+/) and the colours of the Console's tokens (light and dark follow by themselves).
`SqlEditor` (the data explorer and the report builder use it) is a thin wrapper over it (`language="sql"`).

```tsx
import { CodeEditor } from '@qodalis/console-kit';

const editor = useRef<CodeEditorHandle>(null);
<CodeEditor language="mongo" insertRef={editor} value={text} onChange={setText} label="Query" onRun={run}
  completions={[{ label: 'users', kind: 'object', detail: 'collection' }]} />;
editor.current?.insert('users');
```

YAML and JSON documents with the caller's problems underlined and completion from a JSON Schema (the flows and jobs code
views, the flow import):

```tsx
<CodeEditor
  language="yaml"
  value={text}
  onChange={setText}
  readOnly={!canEdit}
  errors={problems}            // [{ line: 3, column: 5, message: 'steps[0].url is required' }], 1-based
  schema={flowSchema}          // a JSON Schema: completion of keys and values (YAML only)
  label="Flow code"
  minHeight="20rem"
  revealLine={{ line: 3, column: 5, key: clicks }}  // moves the cursor there (a new key does it again)
  undoableValue                // a text set from outside can be undone
/>
```

- **`language`**: `'sql' | 'mongo' | 'redis' | 'http' | 'json' | 'yaml' | 'text'`. `json` highlights a JSON document, with `//` and `/* */` comments tolerated (the raw parameters view of the data explorer uses it); `yaml` highlights YAML, indents with Tab by two spaces, opens an indented block when Enter follows `key:` and toggles `#` comments. `mongo` (`db.users.find({ $gt: … })`, `//` comments,
  `ObjectId(…)`, regex literals), `redis` (the command, its arguments, quoted strings, `#` comments) and `http` (`POST /orders/_search`,
  then JSON) have small built-in grammars; `text` has no highlighting.
- **`value`**, **`onChange`**, **`label`** (the accessible name), **`placeholder`**, **`readOnly`** (selectable, not editable),
  **`minHeight`** (default `14rem`) and **`fill`** (fills the height of its parent, the text scrolls inside). A `value` set from
  outside replaces only what differs, so the cursor stays when the text around it is the same, and is **not undoable** (Ctrl+Z
  cannot turn a tab's text into another document's) unless **`undoableValue`** is set (`SqlEditor` sets it: a value set from
  outside stays undoable there, as it always was). **`documentKey`** (a tab id): while it stays the same `value` is diffed in as
  above; when it changes the editor starts a new document with `value`: empty undo history, the cursor at the start (the page
  passes the active tab's id). **`className`** adds classes on the root, which carries `qd-code-editor` (`SqlEditor` adds
  `qd-sql-editor`; the Console's phone rule sets the 16px font on `.qd-code-editor .cm-editor`).
- **`onRun`** (Ctrl/⌘+Enter) and **`onRunStatement`** (Ctrl/⌘+Shift+Enter, e.g. the statement under the cursor) are bound only when
  given and prevent the default of the key, so a page shortcut with the same keys (`useShortcuts`) does not run a second time.
  **`selection(text)`** is called on every selection change with the selected text (`''` when none).
- **`dialect`**, **`sqlSchema`** ({@link toCompletionSchema}) and **`parameters`** (offered as `@name`, not after `@@`) are for `sql`. **`parameterMarks`** (`{ find(text), describe(name) }`) highlights the parameters in the text, underlines the ones `describe` reports as missing and shows its text in a tooltip on hover; hand it a new object when a value changes.
- **`errors`** `[{ line, column, message }]` (1-based; positions outside the text are clamped into it) are underlined where they
  point (the word at that position, or one character) with a mark in the gutter and the message as a tooltip. The editor checks
  nothing itself: check the text yourself (for example on the server, 400 ms after typing stops) and pass the problems back.
  The gutter and tooltips exist only while the prop is given (an empty list turns them on). Works for every language.
- **`schema`** (a JSON Schema, `yaml` only): at the cursor's path the editor offers the keys not yet taken at that level and the
  `enum`, `const`, `examples` or `default` values of the key being typed, with `title` as the detail and `description` beside it
  (a list of words for the other languages is `completions`). It follows `properties`, `items`, `$ref` (`#/definitions/…`,
  `#/$defs/…`) and `oneOf`/`anyOf`: a branch is chosen by a sibling key whose property has a `const` (`type: if` in a list
  item offers the keys of the `if` branch only; with no type yet, the keys of every branch and the types as values). Nothing is
  offered inside quoted text, comments or block scalars. JSON has no schema completion.
- **`revealLine`** `{ line, column, key }` moves the cursor to a position (1-based, clamped), scrolls it into view and focuses
  the editor; a new `key` does it again. Use it for a list of problems under the editor.
- **`completions`** `[{ label, kind: 'object' | 'field' | 'keyword' | 'function', detail? }]`: offered while typing when the word before
  the cursor (letters, digits, `_ $ . : -`) is contained in the label, in any case; after a dot the part after the last dot is
  matched too and is all that is replaced (`db.us` offers `users`, which replaces `us`); for SQL they are added to its own completion.
- **`insertRef`** gives a handle: `insert(text)` replaces the selection and focuses the editor, `format(next)` replaces the whole text
  (the cursor stays when the text around it is the same), `cursor()` is the offset of the cursor.
- **Files**: `language` also takes `markdown`, `html`, `css`, `javascript`, `typescript`, `xml`, `python` and `shell`; each is its own chunk,
  fetched when a file of that language opens (the text shows plain until it arrives, or stays plain offline). `languageForFile(name, mime?)`
  picks the language of a file name. `onSave` binds Ctrl/⌘+S (and keeps the browser from saving the page), `wordWrap={false}` scrolls long
  lines sideways instead of wrapping them (default: wrap).
- **Lazy load**: `CodeEditor` is a wrapper that loads CodeMirror on first use (its own chunk, not in `index.js`) and shows a
  placeholder of `minHeight` meanwhile.
- **Tests of a page that uses it**: mock it with a text area, `PlainCodeEditor` from `@qodalis/console-kit/testing` (same name,
  text and read-only state; the language, errors, schema and reveal position show as `data-language`, `data-errors`, `data-has-schema` and `data-reveal`; Ctrl/Meta+Enter calls `onRun`, Ctrl/Meta+Shift+Enter
  `onRunStatement`, Ctrl/Meta+S calls `onSave`, and `insertRef` works on the text area):

  ```tsx
  import { PlainCodeEditor } from '@qodalis/console-kit/testing';
  vi.mock('@qodalis/console-kit', async orig => ({ ...(await orig<typeof import('@qodalis/console-kit')>()), CodeEditor: PlainCodeEditor }));
  ```

## Editing a file: `FileEditor`

`FileEditor` edits one text file with `CodeEditor` and keeps two people from silently overwriting each other. You give it an
adapter that loads and saves the text together with its `etag`; it keeps the dirty state, binds Save (button and Ctrl/⌘+S),
Revert and a word-wrap switch, asks before the tab closes with unsaved changes, and, when the save is refused with status 412
(the file changed after it was opened), fetches the server's version and shows it beside yours with **Overwrite** (saves yours over
it) and **Reload** (drops yours). A file that is gone offers Overwrite only, which calls `save(content, '')`: create it then. A file the
server refuses to send as text (413 `too_large`, 415 `not_text`) is explained, any other failure has Retry.

```tsx
import { FileEditor, readText, writeText, useConsole, type FileEditorHandle } from '@qodalis/console-kit';
// readText and writeText are the kit's client of /api/qd/fs

const { fetch } = useConsole();
// Memoize the adapter: a new one reloads the file
const adapter = useMemo(() => ({
  load: () => readText(fetch, path),
  save: async (content, etag) => writeText(fetch, path, content, etag ? { ifMatch: etag } : { ifNoneMatch: true }),
}), [fetch, path]);

const editor = useRef<FileEditorHandle>(null);
<FileEditor adapter={adapter} name="notes.md" editorRef={editor} onDirtyChange={setDirty} />
// before leaving: if (editor.current?.isDirty()) ask first
```

`readOnly` shows the text without Save; `language` overrides the one picked from `name`; `fill` takes the parent's height. The adapter is
not tied to the filesystem API: any store that can compare versions (a setting with a revision, a template) works.

## Choosing files: `FilePicker` and `FileField`

Files are the Console's shared media store: every plugin that needs a picture, a document or a font lets people pick it from the
server's file storage instead of keeping its own uploads. `FilePicker` is the dialog; `FileField` is the form field built on it.

```tsx
import { FilePicker, FileField, FileManyField, useForm, required, SubmitButton, type PickedFile } from '@qodalis/console-kit';

// A dialog by itself: onPick gets [{ path, name, size, mime, etag }]
<FilePicker open={open} onClose={() => setOpen(false)} onPick={files => { link(files[0]); setOpen(false); }}
  kind="image" accept={['.png', '.jpg', '.webp']} startPath="/site-media" />

// A field of a form: the value is a PickedFile (null while none), Save stays disabled until a required file is chosen
const form = useForm<{ cover: PickedFile | null; gallery: PickedFile[] }>({ initial: { cover: null, gallery: [] }, rules: { cover: required() } });
<FileField form={form} name="cover" label="Cover image" kind="image" required />
<FileManyField form={form} name="gallery" label="Gallery" kind="image" />
<SubmitButton form={form}>Save</SubmitButton>
```

- **Props**: `kind` (`image` | `video` | `audio` | `font` | `document` | `any`, default `any`: the server filters by it, and files that do not fit
  `accept` (extensions) are dimmed and cannot be chosen; folders always open), `multiple`, `startPath`, `value` (paths already chosen, they
  start selected), `title`. Inside a Console extension the Console's `fetch` is used; elsewhere pass `fetch`.
- **Inside**: the folder tree with the server's roots at the top, a grid (thumbnails for pictures, loaded through the download route with
  `inline=1` only when they scroll into view) or a list of the open folder, a location bar, recursive search, sort, paging (`page`, `size`,
  `{ items, total }`), upload by button or by dropping files into the open folder (a name that is taken is kept as `name (2).ext`, a type that
  does not fit is refused before anything is sent) and "New folder". Without the `files:write` permission, or in a read-only root, people can
  choose but not upload (`canWrite` overrides the permission check).
- **Keyboard**: arrows move, Home and End jump, Enter opens a folder or chooses, Space selects, Backspace goes up, Escape closes; Tab stays inside
  the dialog and focus goes back to what opened it.
- **Plugin settings schemas**: a string property with `format: "file"` (optionally `fileKind` and `accept`) is drawn as a file choice by
  `SchemaForm` and holds the file's path.
- **Tests**: `fakeFileServer(files, options)` from `@qodalis/console-kit/testing` is an in-memory `/api/qd/fs` (paging, sort, search, conditional
  writes, `in_use`, upload, download) to pass as `fetch` (or as the fake Console's server).
- `FolderTree`, `Thumbnail`, `FileIcon`, `NewFolderDialog`, `useFsListing` and the client (`listFiles`, `readText`, `writeText`, `uploadOne`,
  `removeEntries`, `transferFiles`, …) are exported for pages that build on the same API.

## Workbench components

Generic building blocks for tool-like pages (the data explorer is built from them). All of them are keyboard operable, named
for screen readers, themed with the kit's tokens and translated; labels the caller must supply are `label` props.

```tsx
import { Tabs, SplitPane, Tree, SidePanel, ContextMenu, DataGrid, useStoredJson, useShortcuts } from '@qodalis/console-kit';
```

- **`Tabs`** `{ tabs: { id, label, icon?, closable?, dirty? }[], active, onChange(id), onClose?(id), onRename?(id, title),
  renaming?: string | null, onRenamingChange?(id | null), onAdd?, label, idPrefix? }`: `role="tablist"`; each tab is `role="tab"`
  with the DOM id `tabId(idPrefix, id)` = `<idPrefix>-tab-<id>`; `idPrefix` is unique per strip by default (`useId`), so give one
  (`idPrefix="results"`) when a panel names its tab: `<div role="tabpanel" aria-labelledby={tabId('results', id)}>`. Roving
  tabindex, Left/Right/Home/End move and select. A closable tab has a close button, closes on a middle click and on Delete; when
  the focus was in the strip, it moves to the tab that becomes active. `dirty` adds a dot (announced as "Unsaved changes"); a double
  click or F2 renames (Enter commits, Escape cancels, empty is ignored; the focus returns to the tab, but not when it left the
  field by itself). To start a rename from a menu give `renaming` (the tab id, or `null`) and `onRenamingChange`, which reports a
  start (`id`) and the end (`null`); without `renaming` the strip keeps that state itself. `onAdd` shows a "+" button. The strip
  scrolls sideways when the tabs overflow.
- **`SplitPane`** `{ direction: 'horizontal' | 'vertical', size, onSize, min, max, collapsed?, onCollapse?, label, children: [a, b] }`:
  `size` is the first pane's size in pixels (controlled, so the page can store it). The separator (`role="separator"`, focusable)
  drags with the pointer, moves 16px with the arrows, to `min`/`max` with Home/End and toggles `collapsed` through `onCollapse`
  with Enter; a collapsed first pane is hidden, not unmounted (an arrow, Home/End or a drag while collapsed expands it through
  `onCollapse(false)` instead of changing a hidden size). The size shown is clamped to `[min, max]`; losing the pointer capture ends
  a drag. `horizontal` puts the panes side by side.
- **`Tree`** `{ nodes: TreeNode[], expanded: ReadonlySet<string>, onToggle(node, open), onActivate(node), onContextMenu?(node, point),
  selected?, onSelect?(node), renderActions?(node), label }` with `TreeNode = { id, label, icon?, badge?, detail?, hasChildren?,
  children?, loading?, data? }`: `role="tree"`. Lazy: a node with `hasChildren` and no `children` is opened through `onToggle`,
  which fetches them (set `loading`: a spinner row shows meanwhile). One item is tabbable; Up/Down/Home/End move, Right opens or
  goes to the first child, Left closes or goes to the parent, typing jumps by name, Enter or a double click activates, Space or a
  click selects. A right click, Shift+F10 and the ContextMenu key call `onContextMenu` with the point to open a `ContextMenu` at.
  **Node ids must be unique in the whole tree** (a column `id` under two tables needs `table.column` ids). When the focused row
  disappears (its parent was closed, `nodes` was replaced) the focus moves to its closest remaining ancestor or the row at its place.
  `renderActions` (a "⋯" `DropdownMenu`) is for the pointer: it is rendered next to the `treeitem`, not inside it (so it is not
  part of the item's name), and its buttons are taken out of the Tab order; **the keyboard path to a node's actions is
  `onContextMenu`** (Shift+F10, the ContextMenu key). `actionsLabel` (a translated text such as "Shift+F10 opens the actions")
  describes every row through `aria-describedby` for screen readers.
- **`ContextMenu`** `{ open, point: { x, y } | null, items, onClose, label }`: the `DropdownMenu` items and list (`role="menu"`, arrows,
  type-ahead, Escape, a press outside closes) placed at the point and kept inside the window. The first enabled item has the focus
  when it opens; after Escape, Tab or an item the focus returns to the element that had it when the menu opened (not after a press outside).
- **`SplitPane` `maximized`**: `'first' | 'second' | null` shows one pane alone (the other is hidden, not unmounted) and hides the separator;
  the data explorer uses it to maximise the results.
- **`SplitButton`** `{ children, onClick, items: MenuEntry[], menuLabel, disabled?, title?, variant?: 'default' | 'primary', className? }`: one control of
  two halves, the main action and an arrow that opens a `DropdownMenu` of related ones (`role="group"`; a disabled button disables both
  halves). The data explorer's Save is one (Save, with Save as and Share in the menu). `DropdownMenu` also takes `disabled`.
- **`SearchBox`** clears its text on Escape (the key does not reach a page shortcut while the box has text).
- **`SidePanel`** `{ open, onClose, title, children, width?: 'md' | 'lg', actions? }`: on a wide screen a panel fixed to the right edge
  (`role="complementary"` named by `title`, not modal: the page stays usable; Escape inside it and the close button close it); on a
  phone a full-screen `Modal`.
- **`DataGrid`** `{ columns: { key, label, type?, align? }[], rows: unknown[][], rowKey?, sort?: { key, direction }, onSort?(key),
  widths?: Record<string, number>, onWidths?, selected?, onSelect?(rowIndex), renderCell?(value, column, rowIndex), totalRows?,
  firstRow?, label, emptyMessage }`: `role="grid"` with a sticky header (the type under the name, `aria-sort` on the sorted column), one tabbable
  cell and arrow/Home/End/PageUp/PageDown movement. It renders every row it gets (paging is the caller's) and identifies columns by
  `key`, so `SELECT a.id, b.id` works (row keys must be unique too). Columns resize by dragging the handle at the header's right
  edge or Left/Right on it (16px, 48 to 2000px; widths are controlled; the handles exist only with `onWidths`). The default cell shows
  `String(value)` (its `title` is cut at 200 characters) and a dimmed "NULL" for `null`/`undefined`. When `rows` is one page, give
  `totalRows` (`aria-rowcount`) and `firstRow` (the page's offset, for `aria-rowindex`). With no columns the grid itself is the Tab
  stop; Ctrl or Cmd with Home/End jump to the first and last cell; the selected row is tinted with the primary colour.
- **`useStoredJson(key, validate, fallback)`** returns `[value, set]`: remembered in localStorage, read on mount and again whenever
  `key` changes (before any write: a key that is not final yet, such as one with a user id, cannot overwrite another one's value);
  corrupt JSON, a value `validate` refuses (return `undefined`; `null` is a value) and blocked storage give `fallback`; the setter
  writes under the current key and never throws; it takes the value or a function of the current one, and follows another window that changes the key (the `storage` event).
- **`useShortcuts(bindings)`** with `{ keys: 'Mod+Enter' | 'Alt+N' | '?' | 'Escape', label, run, when?, inFields? }` (`Mod` is Cmd on
  Apple, Ctrl elsewhere) listens on `window`. It skips a key that a component already handled (`defaultPrevented`: the code editor's
  run keys, a menu's or panel's Escape). A binding without `Mod` is ignored while a field (input, textarea, select, the code editor)
  has the focus, Alt ones included (Option+E types an accent on a Mac); `inFields: true` opts one in. Escape never reaches `window`
  while the editor has the focus (the editor handles it itself). A key held down (`repeat`) and a key of an input method (`isComposing`) fire nothing: a page's "cancel" needs another key or its own handler.
  `ShortcutSheet { open, onClose, bindings, title }` (in `components/`, so a module's Tailwind scan finds its classes) lists them in
  a dialog; `shortcutLabel(keys)` gives the key names.
- **`useIsPhone()`**: true below Tailwind's `sm` (false where `matchMedia` is missing, as in tests).
- **`copyText(text)`** resolves `true`, or `false` when nothing worked: it uses the Clipboard API and, where that is missing (a
  Console on plain `http://`) or refuses, a hidden text area with `execCommand('copy')`; **`downloadBlob(blob, name)`** saves a blob
  through a temporary link (the object URL is revoked a second later).

In tests jsdom has no layout, `matchMedia`, `ResizeObserver` or `PointerEvent`: the components work without them (a missing
`matchMedia` counts as a wide screen), so test behaviour through roles and keys, not measured sizes.

## Forms from a schema

`SchemaForm` draws the settings a JSON schema describes, and `validateAgainstSchema` checks them. They keep no state: the
host holds the value (in `useForm`, so Save stays disabled while it is invalid). Use them inside an extension: the
event-type and permission fields ask the server.

```tsx
import { SchemaForm, SubmitButton, custom, useForm, validateAgainstSchema, type JsonSchemaSubset } from '@qodalis/console-kit';

function StepSettings({ schema, onSave }: { schema: JsonSchemaSubset; onSave: (config: Record<string, unknown>) => Promise<void> }) {
  const form = useForm({
    initial: { config: {} as Record<string, unknown> },
    // the first problem of the schema is the field's error, so `form.valid` (and SubmitButton) follow the schema
    rules: { config: custom<Record<string, unknown>>(config => Object.values(validateAgainstSchema(schema, config))[0]) },
  });
  return (
    <form id={form.formId} onSubmit={form.handleSubmit(v => onSave(v.config))} noValidate>
      <SchemaForm
        schema={schema}
        value={form.values.config}
        onChange={config => form.setValue('config', config)}
        errors={validateAgainstSchema(schema, form.values.config)}
        variables={[{ path: 'trigger.data.id' }, { path: 'steps.fetch.output.status' }]}
      />
      <SubmitButton form={form}>Save</SubmitButton>
    </form>
  );
}
```

- **The schema** is the subset of `JsonSchemaSubset`: `type: 'object'` with `properties` of type `string`, `number`,
  `integer`, `boolean`, `array` (items `string`, or numbers) and `object`; the keywords `enum`, `required`, `default`,
  `title`, `description`, `minimum`, `maximum`; and for strings `format`: `template` (the default), `expression`,
  `multiline`, `cron`, `duration`, `command`, `event-type`, `time-zone`, `permission`, `json`. Anything else is drawn as a JSON
  textarea.
- **Fields**: text input, select (enum), number input, checkbox, string list, key-value editor (an object whose values
  are all strings; switch to JSON by hand) or JSON textarea, textarea (`multiline`), `cron` and `duration` with their format
  as a hint, `event-type` (a select of `GET /api/v1/qd/events/catalog?size=100`, a text input when that fails or is
  empty, and a value that is not listed, such as `ns:*`, can always be typed), `permission` (`PermissionSelect`).
  Labels come from `title` (else the key), help from `description`, `*` from `required`, the placeholder from `default`.
- **`variables`** (`{ path, label?, type? }[]`): expression and template fields get a "Variables" menu that inserts the
  path at the cursor, bare in an expression and as `{{ path }}` in a template.
- **`errors`** (property name to a kit message or text; a server's plain text works) are shown under the fields, from `validateAgainstSchema` or from the server.
- **`validateAgainstSchema(schema, value)`** reports missing required values (`Required`), wrong types, values outside
  `enum`, `minimum` and `maximum`, and bad cron, duration, time zone and JSON. It does not check expression or template
  syntax: the server does. Its messages are kit message keys (`{ key, params }`, translated in the 11 languages by the form),
  which `custom()` accepts as a rule's result. Cron is five fields of digits, `*`, `/`, `,` and `-` (no names, `L`, `W`, `#`, `?`).
  Every text the form shows is in `kitMessages` (keys `schema…`).

## Blocks for the site builder: `registerSiteBuilderExtension`

A Console module can add blocks to the site builder (the Site page's editor) for a block pack its server plugin registered with the site plugin (`site.blocks`):

```ts
import { registerSiteBuilderExtension } from '@qodalis/console-kit';

registerSiteBuilderExtension({
  pack: 'weather', // the plugin id of the server's block pack
  name: 'Weather', // its name in the block picker (default: the id)
  blocks: [{
    type: 'weather:forecast',
    label: 'Weather',
    group: 'Weather',
    fields: [{ name: 'city', label: 'City', type: 'string', required: true }], // used when the server's definition has none
    defaults: { units: 'metric' },
    script: true, // the block runs a script on the published site: the builder says it does not run while editing
    // Inspector: MyInspector, // optional: replaces the generated fields (props: siteId, blockType, settings, onChange, disabled)
  }],
});
```

The block is offered, under "From <name>", only on a site whose server has the pack (the site's catalogue has the block from that pack): registering never makes a block up. The registry lives on `globalThis`, so every module's own copy of the kit shares it. Registering a pack again replaces it; the function it returns removes it. `modules/weather` has an example.

## Tests

`@qodalis/console-kit/testing` mounts a page with a fake context whose `fetch` answers from a function
(needs `@testing-library/react`):

```tsx
import { fakeConsole, json, mountExtension } from '@qodalis/console-kit/testing';
import billing from '../src/index';

const fake = fakeConsole('billing', { server: path => json([]), permissions: ['billing:read'] });
const unmount = await mountExtension(billing, fake.context);
// fake.state.requests: what the page asked the server
```

`fakeConsole(id, { server, config: { refreshSeconds: 60 } })` makes it a plugin from the plugin store with these settings;
`fake.setConfig(values)` changes them as a save on the Configuration tab of System would.

## Styles

```css
/* src/styles.css */
@tailwind components;
@tailwind utilities;
```

```js
// tailwind.config.js
import kit, { extensionScope } from '@qodalis/console-kit/tailwind-preset';

export default {
    presets: [kit],
    content: ['./src/**/*.{ts,tsx}', './node_modules/@qodalis/console-kit/dist/**/*.js'],
    corePlugins: { preflight: false }, // the Console has its base styles
    important: extensionScope('my-extension'), // the page's classes apply only inside its own mounts
};
```

`important` is required, and it must be the extension's scope: the Console loads every extension's stylesheet into its
own page, and unscoped utility classes (`.grid-cols-1`, ...) would override the Console's responsive layout on its other
pages. `extensionScope('my-extension')` is

```css
:is(.qd-extension[data-qd-ext="my-extension"], .qd-extension:not([data-qd-ext], [data-qd-overlays]))
```

with `my-extension` the id the server registers the extension under (a build registered under several ids, as the users
module is `users` and `account`, passes an array). The Console puts the class `qd-extension` and the attribute
`data-qd-ext="<id>"` on the element it mounts the page (and each Overview card or Config editor) into, and
`defineExtension` renders the kit's modals, menus, selects and tooltips into a body-level element with the same class
and attribute (the id it was mounted under). The id is in the scope because every extension's stylesheet carries the
same utilities under the same class: with the class alone, a `.hidden` of an extension loaded later would beat the
`sm:table-cell` of an extension loaded earlier (same specificity, later wins) and hide its table columns until the page
is reloaded. With the id, each stylesheet applies only inside its own extension's mounts. The second part,
`:not([data-qd-ext])`, keeps the styles working on a Console that sets the class alone (older than the attribute; it
then behaves as before), and does not match the dialogs and menus of a module built with an older kit.

The kit sets the attribute itself, from the id your build put in the CSS, so it cannot disagree with the selector
whatever id the server registers the module under: pass the same id to the build's plugin (`qodalisConsoleRuntime({ ids:
['my-extension'] })`, see "Build"; the official modules read both from one place, `modules/vite.module.ts` and
`modules/tailwind.module.js`). A module built the old way (its own copy of the kit) puts it in the bundle with `define:
{ __QD_EXTENSION_IDS__: JSON.stringify(['my-extension']) }` instead. Without either the kit uses the id the Console
mounts the module under, which must then equal the one in `extensionScope(...)`.

The preset maps every color to the Console's theme variables (`bg-surface`, `text-muted`, `border-border`,
`text-error`, ...), so the page follows the server's color scheme. `@qodalis/console-kit/styles.css`
holds the classes the kit's components use, for pages that do not run Tailwind.

## Build

A module is built for the Console's **shared runtime** (Console API 2, Console 3.7.0): the Console provides React, React
DOM and this kit once, and every module it loads uses them, so `dist/extension.js` holds only your own code and your own
libraries (the weather page is 28 kB instead of 257 kB).

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { qodalisConsoleRuntime } from '@qodalis/console-kit/vite';

export default defineConfig({
    plugins: [react(), qodalisConsoleRuntime({ ids: ['my-extension'] })],
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
        lib: { entry: 'src/index.tsx', formats: ['es'], fileName: () => 'extension.js', cssFileName: 'extension' },
        rollupOptions: { output: { inlineDynamicImports: true } },
    },
});
```

Write your code as before (`import { useState } from 'react'`, `import { defineExtension } from '@qodalis/console-kit'`):
the plugin replaces `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client` and `@qodalis/console-kit` (also when
your libraries import them) with small modules that read them from the Console
(`globalThis[Symbol.for('qodalis.console.runtime')]`, provided by `provideConsoleRuntime` in the Console). Libraries that
are not React or the kit stay in your bundle. Set `"qodalis": { "consoleApi": 2 }` in the package.json of a module built
this way, so a server or the plugin store only offers it to a Console that has the runtime.

**Compatibility.** A module needs a Console **at least as new as the kit it was built with** (the kit's API may have
grown since the Console's copy): on an older Console, or on one before the runtime (before 3.7.0), the page says *"This
page needs Qodalis Console 3.7.0 or newer."* or *"This page needs Qodalis Console X or newer (this one is Y)."* instead
of failing in a way nobody can read. The reverse always works: a newer Console runs every module built for an older
kit, and **a module built the old way keeps working**: one that bundles its own React and kit (drop the plugin, alias or
depend on the kit as before, with the `define`s above and below) never reads the runtime and runs in the same Console
next to runtime modules. Only a module built for the runtime needs a Console with it.

Without the plugin, the old build (React and the kit bundled in, independent of the Console's versions):

```ts
export default defineConfig({
    plugins: [react()],
    define: {
        'process.env.NODE_ENV': JSON.stringify('production'),
        __QD_EXTENSION_IDS__: JSON.stringify(['my-extension']),
        // the code editor comes from the Console shell, CodeMirror is not bundled in
        __QD_HOSTED_EDITOR__: 'true',
    },
    build: {
        lib: { entry: 'src/index.tsx', formats: ['es'], fileName: () => 'extension.js', cssFileName: 'extension' },
        rollupOptions: { output: { inlineDynamicImports: true } },
    },
});
```

The output (`dist/extension.js`, `dist/extension.css`) is what the plugin serves as `entry` and `styles`. Keep it to
these two files (`inlineDynamicImports` bundles lazy imports in): the plugin store records and the servers install only
`extension.js` and `extension.css`, so a chunk next to them would be missing on a server that installed the plugin from
the plugin store.

A complete example is in [example/](example/) (`npm run build:example -w kit` in this repository).

## Moving from the dashboard kit

The kit had another package name before the admin UI was renamed Qodalis Console; that package is deprecated and no longer published. To move:

1. Depend on `@qodalis/console-kit` instead of the old kit package (`npm install -D @qodalis/console-kit`)
   and change the imports (`@qodalis/console-kit`, `@qodalis/console-kit/testing`, `@qodalis/console-kit/styles.css`,
   `@qodalis/console-kit/tailwind-preset`).
2. Rename what you use (the old names were removed in 3.1.0):

| Before | Now |
|---|---|
| `useDashboard()` | `useConsole()` |
| `fakeDashboard()` (testing) | `fakeConsole()` |
| `DashboardExtension`, `DashboardExtensionContext`, `DashboardExtensionInfo`, `DashboardExtensionConfig` | `ConsoleExtension`, `ConsoleExtensionContext`, `ConsoleExtensionInfo`, `ConsoleExtensionConfig` |
| `DashboardMount`, `DashboardOverview`, `DashboardTheme` | `ConsoleMount`, `ConsoleOverview`, `ConsoleTheme` |
| `DashboardPluginConfig`, `DashboardPluginConfigEntry`, `DashboardPluginConfigType`, `DashboardPluginConfigValue` | `ConsolePluginConfig`, `ConsolePluginConfigEntry`, `ConsolePluginConfigType`, `ConsolePluginConfigValue` |
| `context.dashboardVersion` | `context.consoleVersion` |

3. In the package.json of a plugin for the plugin store, use `"kind": "console"`, the keyword `qodalis-console-plugin` and
   `qodalis.consoleApi`; register pages with `addConsoleExtension` on servers that have it.

A bundle built with the old kit keeps running only if it does not read `dashboardVersion`; rebuild it against kit 3.1.0 anyway (the styling contract changed too).
