# @qodalis/console-module-messaging

The Messaging page of Qodalis Console (the Qodalis CLI servers' admin UI), a [Console extension](../../docs/extensions.md)
built with the kit. The servers' messaging plugins (Node `@qodalis/cli-server-plugin-messaging`, Python
`qodalis-cli-server-plugin-messaging`, .NET `Qodalis.Cli.Plugin.Messaging`) embed its build and register it (id
`messaging`, group `system`, permission `messaging:read`). The contract is
`web-cli/docs/superpowers/specs/2026-12-14-messaging-plugin-design.md` (the admin API under `/api/v1/qcli/messaging`).

Tabs (`?tab=`), each shown only with its permission:

- **Log** (`messaging:read`): statistics tiles of the last 24 hours, 7 or 30 days (`/stats?since=`) and the delivery log,
  filtered by status, channel, recipient, template, tag and a since and until date (`since`, `until`, all in the URL) and paged by the server. A message
  (`?message=<id>`) shows its fields, the **status timeline**, the content as sent (the HTML in a sandboxed iframe, or the
  text), the template data, **Retry** (failed, `messaging:manage`) and **Cancel sending** (queued, asks). The list, the tiles
  and the open message reload on the `messaging.message.status` server event.
- **Templates** (`messaging:manage`): templates per key, channel and language with Default or Customised. The editor
  (`?edit=<key>&editChannel=&editLanguage=`) has the subject, text and HTML, the sample data (JSON, prefilled from the
  variables the template uses) and a **live preview** from `POST /templates/preview` 400 ms after typing stops. A syntax
  error (400 `{ error, position, line, column }`) is shown with its line and column, from the preview and from Save. **Save**, **Reset to
  default** (asks) and **Send test** (of the saved template).
- **Providers** (`messaging:admin`): per channel in failover order (the first is the primary; ↑ and ↓ swap priorities), add,
  edit, test and delete. Settings per type (console, capture, webhook, smtp, resend, fcm, telegram). **Secrets** arrive
  masked: they are never put in an input, and are sent only when typed (an edit that leaves them empty keeps them).
  Providers added in code (`readOnly`) can be tested only.
- **Suppressions** (`messaging:admin`): channel filter and address search (on the server), add, remove (asks).
- **Capture inbox** (`messaging:read`): what the capture provider kept; the HTML is shown in the sandboxed frame; Clear
  needs `messaging:manage`.

**Email HTML is untrusted.** Every email is rendered in an `<iframe sandbox="">` (no scripts, forms, navigation or
same-origin access) with a content security policy of `default-src 'none'; img-src data:; style-src 'unsafe-inline'`, so a
message cannot run code or load anything (tracking pixels) from the network. The frame has a white background in both
themes, as mail clients do. The template and body editors are plain monospace text areas (the Console has no shared
code editor).

```bash
npm run build -w modules/messaging    # dist/extension.js + extension.css
```
