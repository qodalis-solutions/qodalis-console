# Screenshots needed for the Console site

Created by the documentation refresh of the Console site. A later task takes the pictures and **deletes this file**.

Rules for every picture: WebP, saved in `site/src/assets/console/<name>.webp` (the `<img>` is already in the page and shows a broken image until the file exists). Take them from the Node server's demo (server-node) on Console 3.4.0 with the demo data and the plugins named in the state column, signed in as `root`. Desktop is 1440x900, phone 390x844. Use demo data only (no real names, addresses or tokens). The brand must read "Qodalis Console".

## New pictures (already referenced by pages)

| File | Console route | State to show | Viewport | Theme | Used on (docs page) |
|---|---|---|---|---|---|
| `audit.webp` | `/qd/admin/x/audit` | a day of activity with sign-ins, a group change and a deleted token | desktop 1440x900 | dark | Logs and audit |
| `content.webp` | `/qd/admin/x/content` | Articles tab with 8 articles in mixed statuses | desktop 1440x900 | dark | Content |
| `data-explorer-workbench.webp` | `/qd/admin/x/data-explorer` | a SQLite source with a query run and 5 result rows, dark | desktop 1440x900 | dark | Data explorer |
| `docker.webp` | `/qd/admin/x/docker` | Containers tab with 5 containers, one unhealthy | desktop 1440x900 | dark | Docker |
| `files.webp` | `/qd/admin/x/filesystem` | the Filesystem page (its heading reads Files; the sidebar entry reads Filesystem): a folder with 6 files including an image and a text file | desktop 1440x900 | dark | Filesystem |
| `logs.webp` | `/qd/admin/logs` | a server with a few warnings and one error, the live tail on | desktop 1440x900 | dark | Logs and audit |
| `messaging.webp` | `/qd/admin/x/messaging` | Log tab with 8 messages, one failed and one bounced | desktop 1440x900 | dark | Messaging |
| `notifications.webp` | `/qd/admin/notifications` | 3 notifications, one unread of each severity | desktop 1440x900 | dark | Notifications |
| `plugins-installed.webp` | `/qd/admin/plugins` | Installed tab with the server plugins and command modules, one card showing Setup not finished | desktop 1440x900 | dark | Plugins and the Plugin store |
| `plugins-setup-wizard.webp` | `/qd/admin/plugins` | wizard open on the Connections step, Back and Next visible | desktop 1440x900 | dark | Plugins and the Plugin store |
| `plugins-store-confirm.webp` | `/qd/admin/plugins?tab=marketplace&kind=server` | Install dialog open for a server plugin that declares site blocks and scripts | desktop 1440x900 | dark | Plugins and the Plugin store |
| `sign-in-github.webp` | `/qd/admin/ (signed out)` | a server with the identity-github plugin | desktop 1440x900 | dark | Sign-in and security |
| `site-address.webp` | `/qd/admin/x/site?tab=settings&section=address` | own domain chosen with one domain name, the result line shown | desktop 1440x900 | dark | Addresses and hosts |
| `site-block-picker.webp` | `/qd/admin/x/site?tab=pages (open a page)` | the block picker open, Marketing group visible | desktop 1440x900 | dark | Pages and blocks |
| `site-forms.webp` | `/qd/admin/x/site?tab=forms` | one form named Contact with 3 fields and 2 new submissions | desktop 1440x900 | dark | Forms and submissions |
| `site-new-site.webp` | `/qd/admin/x/site (New site)` | the dialog open on the Address step with the name Garden Studio and the path /garden-studio | desktop 1440x900 | dark | Your first site |
| `site-overview.webp` | `/qd/admin/x/site (open a site)` | a site with 3 pages, published once; the Overview section open | desktop 1440x900 | dark | Site builder: overview |
| `site-page-editor.webp` | `/qd/admin/x/site?tab=pages (open a page)` | the home page of a landing-page site, a hero block selected | desktop 1440x900 | dark | Your first site |
| `site-publish-dialog.webp` | `/qd/admin/x/site (Publish site)` | a site with two changed pages and one draft page, a note typed | desktop 1440x900 | dark | Publishing and versions |
| `site-publish-done.webp` | `/qd/admin/x/site (Publish site)` | after the first publish: the dialog says Version 1 is live | desktop 1440x900 | dark | Your first site |
| `site-themes.webp` | `/qd/admin/x/site (Themes)` | the Themes list with the ten bundled themes, light | desktop 1440x900 | dark | Themes |
| `site-versions.webp` | `/qd/admin/x/site?tab=versions` | four versions, the third live, one with a build warning | desktop 1440x900 | dark | Publishing and versions |
| `system-server.webp` | `/qd/admin/system/server` | a server with three copies, dark | desktop 1440x900 | dark | The System page |
| `terminal.webp` | `/qd/admin/terminal` | after typing help, dark | desktop 1440x900 | dark | Terminal and commands |

## Existing pictures to retake

They predate 3.1 (brand "Qodalis Cli Admin", versions beta.46 and beta.57, the old menu). Keep the file name so no page changes. Same rules; dark theme unless the alt text says light.

The new pages also use these existing files, so their state matters: `users`, `jobs`. `jobs.webp`: Jobs tab, 6 jobs with coloured tags, one failing. `users.webp`: alice, bob (disabled), carol (must change password) and root.

| File | Used on |
|---|---|
| `console/console-system-config.webp` | console/console.component.html |
| `console/database-migrations.webp` | console/console.component.html |
| `console/database.webp` | console/console.component.html |
| `console/flows-tasks-palette.webp` | pages/home/home.component.ts, tasks/flows-and-tasks/flows-and-tasks.component.html |
| `console/flows-tasks-step-settings.webp` | tasks/flows-and-tasks/flows-and-tasks.component.html |
| `console/flows-trigger-error.webp` | tasks/flows-and-tasks/flows-and-tasks.component.html |
| `console/flows-trigger-warning-list.webp` | tasks/flows-and-tasks/flows-and-tasks.component.html |
| `console/jobs.webp` | jobs/console/console.component.html |
| `console/new-password.webp` | getting-started/getting-started.component.html |
| `console/overview-modules.webp` | console/console.component.html |
| `console/overview.webp` | console/console.component.html, getting-started/getting-started.component.html, what-is-console/what-is-console.component.html |
| `console/reports-data-explorer-parameters.webp` | reports/data-providers/data-providers.component.html |
| `console/reports-list.webp` | reports/console/console.component.html, reports/overview/overview.component.html |
| `console/reports-overview-pin.webp` | reports/console/console.component.html |
| `console/reports-viewer-with-charts.webp` | pages/home/home.component.ts, reports/console/console.component.html |
| `console/reports-visual-builder.webp` | reports/console/console.component.html |
| `console/tasks-board.webp` | pages/home/home.component.ts, tasks/console/console.component.html |
| `console/tasks-drawer-flow-comment.webp` | tasks/console/console.component.html, tasks/flows-and-tasks/flows-and-tasks.component.html |
| `console/tasks-members-flow.webp` | tasks/flows-and-tasks/flows-and-tasks.component.html |
| `console/tasks-my-work.webp` | tasks/console/console.component.html |
| `console/tasks-project-settings.webp` | tasks/console/console.component.html |
| `console/tasks-projects.webp` | tasks/console/console.component.html |
| `console/users.webp` | pages/home/home.component.ts, using/sign-in-and-security/sign-in-and-security.component.html |
| `guide/events-catalog.webp` | events/console/console.component.html |
| `guide/events-connections.webp` | events/console/console.component.html |
| `guide/events-dead-letters.webp` | events/console/console.component.html |
| `guide/events-delivery.webp` | events/transports/transports.component.html |
| `guide/events-detail.webp` | events/console/console.component.html |
| `guide/events-live-picker.webp` | events/console/console.component.html |
| `guide/flows-debug-breakpoint.webp` | flows/tracing-and-debugging/tracing-and-debugging.component.html |
| `guide/flows-debug-dialog.webp` | flows/tracing-and-debugging/tracing-and-debugging.component.html |
| `guide/flows-debug-panel.webp` | flows/tracing-and-debugging/tracing-and-debugging.component.html |
| `guide/flows-debug-paused-first.webp` | flows/tracing-and-debugging/tracing-and-debugging.component.html |
| `guide/flows-debug-run-detail.webp` | flows/tracing-and-debugging/tracing-and-debugging.component.html |
| `guide/flows-run-again.webp` | flows/tracing-and-debugging/tracing-and-debugging.component.html |
| `guide/flows-runs-waiting-filter.webp` | flows/tracing-and-debugging/tracing-and-debugging.component.html |
| `guide/flows-step-trace.webp` | flows/tracing-and-debugging/tracing-and-debugging.component.html |
| `guide/flows-waiting-texts.webp` | flows/tracing-and-debugging/tracing-and-debugging.component.html |
| `screenshots/data-explorer.webp` | pages/home/home.component.ts |
| `screenshots/overview-dark.webp` | pages/home/home.component.ts, using/overview/overview.component.html |
