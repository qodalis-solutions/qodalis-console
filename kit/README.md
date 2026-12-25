# @qodalis/console-kit

Build pages that a plugin adds to Qodalis Console, the web interface of a Qodalis server (Node.js, .NET or Python). The kit
holds the Console's own components, its theme (CSS variables and a Tailwind preset), the texts of its components
in eleven languages, and the extension API. A page built with it looks and behaves like the Console's own pages, in
the light and dark themes and in the reader's language.

The contract between server, Console and extension is in
[docs/extensions.md](https://github.com/qodalis-solutions/qodalis-console/blob/main/docs/extensions.md).

## How an extension works

1. The plugin registers the page on the server: `builder.addConsoleExtension({ id, title, entry, ... })` (Node),
   `cli.AddConsoleExtension(...)` (.NET), `builder.add_console_extension(...)` (Python); servers before the rename
   to Qodalis Console call it `addDashboardExtension`, `AddDashboardExtension`, `add_dashboard_extension`.
2. The plugin serves `entry` (an ES module) and its stylesheet, e.g. under `/qcli/<plugin>/admin/`.
3. The Console lists the page in its navigation (only for users holding its `permission`), and at `/x/<id>` it
   loads the module and calls `mount(element, context)`.

## Install

```bash
npm install @qodalis/console-kit react react-dom
npm install -D vite @vitejs/plugin-react tailwindcss@3 postcss autoprefixer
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
    const api = useApi(); // JSON over the Console's session: api.get('/api/v1/qcli/...')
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
| `config`, `onConfigChange(listener)` | the settings of a plugin from the plugin store (below); `undefined` for built-in extensions; `useExtensionConfig()` reads them and renders again on every change |
| `notify(message, kind)`, `confirm(options)` | the Console's notices and confirm dialog |
| `openSocket(path, params)` (optional member; call it through `useOpenSocket()`) | opens a WebSocket to a server path with a single-use ticket, see below |
| `extension`, `apiBase`, `consoleVersion` (also `dashboardVersion`, deprecated), `apiVersion` | the registration, the server's URL, versions |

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

`const open = useOpenSocket(); const ws = await open('/ws/v1/qcli/docker/exec', { container, cols, rows })` opens a
socket to a server path the way the Console opens its own: it asks a single-use ticket
(`POST /api/v1/qcli/sessions/ws-ticket`, with the Console's session) and sends it as `?ticket=`; a server without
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

With `widgets: ["config"]`, `configEditors` gives the Config page an input for every entry with an `editor` hint
(`{ cron: CronEditor }`, a component taking `ConfigEditorProps`: `entry`, `value`, `onChange`, `disabled`, `error`).
`mountConfigEditor(Component)` makes the same mount function by hand.

With `search: "/?q="` in the registration, the palette offers "Search Billing for …" and opens `/x/<id>/?q=<text>`.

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
  `console-plugins` provider on the Config page (`/config?provider=console-plugins&section=<id>`) and
  `config set console-plugins.<id>.<key> <value>` in the CLI (`dashboard-plugins` on servers before the rename). An update keeps the values the new version still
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
  as a hint, `event-type` (a select of `GET /api/v1/qcli/events/catalog?size=100`, a text input when that fails or is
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

## Code editor

`CodeEditor` edits YAML or JSON in CodeMirror 6: line numbers, history, bracket closing, two-space Tab, and the colours of the
Console's tokens (light and dark follow by themselves).

```tsx
import { CodeEditor } from '@qodalis/console-kit';

<CodeEditor
  language="yaml"
  value={text}
  onChange={setText}
  readOnly={!canEdit}
  errors={problems}            // [{ line: 3, column: 5, message: 'steps[0].url is required' }], 1-based
  schema={flowSchema}          // a JSON Schema: completion of keys and values (YAML only)
  label="Flow code"            // the accessible name
  placeholder="name: my-flow"
  minHeight="20rem"
  revealLine={{ line: 3, column: 5, key: clicks }}  // moves the cursor there (a new key does it again)
/>
```

- **`errors`** are underlined where they point (the word at that position, or one character) with a mark in the gutter and
  the message as a tooltip. Lines and columns start at 1; positions outside the text are clamped into it. Check the text
  yourself (for example on the server, 400 ms after typing stops) and pass the problems back.
- **`revealLine`** `{ line, column, key }` moves the cursor to a position (1-based, clamped), scrolls it into view and focuses
  the editor; a new `key` does it again. Use it for a list of problems under the editor.
- **`readOnly`**: the text cannot be changed but can be selected and copied.
- **`value`** set from outside replaces only what differs, so the cursor stays put when the text around it is the same; an
  equal value does nothing. `onChange` is called for every change of the text, including such a replacement.
- **`schema`** (YAML): at the cursor's path the editor offers the keys not yet taken at that level and the `enum`, `const`,
  `examples` or `default` values of the key being typed, with `title` as the detail and `description` beside it. It follows
  `properties`, `items`, `$ref` (`#/definitions/…`, `#/$defs/…`) and `oneOf`/`anyOf`: a branch is chosen by a sibling key
  whose property has a `const` (`type: if` in a list item offers the keys of the `if` branch only; with no type yet, the
  keys of every branch and the types as values). Nothing is offered inside quoted text, comments or block scalars. JSON has
  syntax highlighting but no completion.
- **Lazy load**: `CodeEditor` is a wrapper that loads CodeMirror on first use (its own chunk, not in `index.js`) and shows a
  placeholder of `minHeight` meanwhile.
- **Tests of a page that uses it**: mock it with a text area, `PlainCodeEditor` from `@qodalis/console-kit/testing` (same name,
  text and read-only state; the language, errors and schema show as `data-language`, `data-errors` and `data-has-schema`):

  ```tsx
  import { PlainCodeEditor } from '@qodalis/console-kit/testing';
  vi.mock('@qodalis/console-kit', async orig => ({ ...(await orig<typeof import('@qodalis/console-kit')>()), CodeEditor: PlainCodeEditor }));
  ```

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
`fake.setConfig(values)` changes them as a save on the Config page would.

## Styles

```css
/* src/styles.css */
@tailwind components;
@tailwind utilities;
```

```js
// tailwind.config.js
import kit from '@qodalis/console-kit/tailwind-preset';

export default {
    presets: [kit],
    content: ['./src/**/*.{ts,tsx}', './node_modules/@qodalis/console-kit/dist/**/*.js'],
    corePlugins: { preflight: false }, // the Console has its base styles
    important: '.qcli-extension', // the page's classes apply only inside it (EXTENSION_SCOPE)
};
```

`important: '.qcli-extension'` is required: the Console loads every extension's stylesheet into its own page, and
unscoped utility classes (`.grid-cols-1`, ...) would override the Console's responsive layout on its other pages. The
Console puts `qcli-extension` on the element it mounts the page (and each Overview card) into, and `defineExtension`
renders the kit's modals, menus, selects and tooltips into a body-level element with the same class.

The preset maps every color to the Console's theme variables (`bg-surface`, `text-muted`, `border-border`,
`text-error`, ...), so the page follows the server's color scheme. `@qodalis/console-kit/styles.css`
holds the classes the kit's components use, for pages that do not run Tailwind.

## Build

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
    plugins: [react()],
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
        lib: { entry: 'src/index.tsx', formats: ['es'], fileName: () => 'extension.js', cssFileName: 'extension' },
        rollupOptions: { output: { inlineDynamicImports: true } },
    },
});
```

The output (`dist/extension.js`, `dist/extension.css`) is what the plugin serves as `entry` and `styles`. React and
the kit are bundled in: the extension does not depend on the Console's versions of them. Keep it to these two files
(`inlineDynamicImports` bundles lazy imports in): the plugin store records and the servers install only `extension.js`
and `extension.css`, so a chunk next to them would be missing on a server that installed the plugin from the
plugin store.

A complete example is in [example/](example/) (`npm run build:example -w kit` in this repository).

## Moving from @qodalis/cli-server-dashboard-kit

The kit was `@qodalis/cli-server-dashboard-kit` before the admin UI was renamed Qodalis Console. The old package gets
the same releases for a while and is then deprecated; its exports keep working. To move:

1. Depend on `@qodalis/console-kit` instead (`npm uninstall @qodalis/cli-server-dashboard-kit && npm install -D @qodalis/console-kit`)
   and change the imports (`@qodalis/console-kit`, `@qodalis/console-kit/testing`, `@qodalis/console-kit/styles.css`,
   `@qodalis/console-kit/tailwind-preset`).
2. Rename what you use (the old names are deprecated aliases of the new ones):

| Before | Now |
|---|---|
| `useDashboard()` | `useConsole()` |
| `fakeDashboard()` (testing) | `fakeConsole()` |
| `DashboardExtension`, `DashboardExtensionContext`, `DashboardExtensionInfo`, `DashboardExtensionConfig` | `ConsoleExtension`, `ConsoleExtensionContext`, `ConsoleExtensionInfo`, `ConsoleExtensionConfig` |
| `DashboardMount`, `DashboardOverview`, `DashboardTheme` | `ConsoleMount`, `ConsoleOverview`, `ConsoleTheme` |
| `DashboardPluginConfig`, `DashboardPluginConfigEntry`, `DashboardPluginConfigType`, `DashboardPluginConfigValue` | `ConsolePluginConfig`, `ConsolePluginConfigEntry`, `ConsolePluginConfigType`, `ConsolePluginConfigValue` |
| `context.dashboardVersion` | `context.consoleVersion` (both are set) |

3. In the package.json of a plugin for the plugin store, use `"kind": "console"`, the keyword `qodalis-console-plugin` and
   `qodalis.consoleApi`; register pages with `addConsoleExtension` on servers that have it.

A bundle built with the old kit needs no change: the Console still passes `dashboardVersion`, and the old names stay exported.
