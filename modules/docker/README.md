# @qodalis/console-module-docker

The Docker page of Qodalis Console (the web interface of a Qodalis server), a [Console extension](../../docs/extensions.md)
built with the kit. The servers' Docker plugins (Node `@qodalis/cli-server-plugin-docker`, Python
`qodalis-cli-server-plugin-docker`, .NET `Qodalis.Cli.Plugin.Docker`) embed its build and register it (id `docker`,
group Operations, order 20, permission `docker:read`, widget `overview`). The contract between the page and the plugins is
`web-cli/docs/superpowers/specs/2026-12-04-docker-plugin-design.md`.

Tabs (`?tab=`), a host picker when there is more than one Docker host (`?host=`):

- **Overview** (the first tab and the default one, `?tab=` absent; an old link without `?tab=` that has `container`, `view`,
  `form` or `image` opens Containers, one with `stack` opens Stacks): per host, summary tiles (containers running, stopped,
  unhealthy, restarting; images, volumes, networks; Docker version; the host's CPUs and memory); **CPU and memory over time**
  from `GET /stats/history` (range 15 min, 1 h, 6 h or 24 h in `?range=`; the whole host, or the five busiest containers and
  the rest in `?chart=top`, each container in its own color and a click on its series opens it); **Top containers now**
  (`/stats`: CPU, a CPU trend, memory against its limit, network and block I/O per second computed from the history's
  running totals, a decrease of a total being a counter reset that is skipped); **Disk usage** (`/df`, reclaimable space, a
  link to System); **Container states** (by state and health) and **Stacks** (a bar per compose project); **Events, last 24
  hours** from `GET /events/summary` (a click on a bar opens System's events list from that hour on, `?evsince=`) and the
  containers that restarted, died or were killed for memory. A server without the two routes (404) or with the sampler off
  gets a short explanation in the affected panels; the rest works. Every part refreshes on its own interval while the browser
  tab is visible (the history never faster than the server's sampling interval).
- **Containers**: name, image, state, status, health, ports, stack, CPU and memory (`/stats`, refreshed every 5 s), a
  search field and a "show stopped" switch; start, stop, restart (`docker:manage`), pause, unpause, kill (asks) and remove
  (`docker:admin`, asks; a running container is force-removed). A container (`?container=`) opens its **Summary**
  (ports, mounts, networks, environment: values of secret-like names arrive masked from the server), **Logs** (last 100 to
  2000 lines, follow by polling `?since=` every 2 s, wrap, copy), **Stats** (CPU and memory line charts from `/stats` polled
  every 3 s, network, disk I/O, processes), **Run command** and **Terminal** (`docker:exec`; an xterm terminal on
  `/ws/v1/qcli/docker/exec`, opened with the kit's ticketed socket). Neither is offered for a protected container.
- **Stacks** (Compose projects): state (`down` for a stack that has a compose file but no containers), containers, services;
  a stack (`?stack=`) shows its containers and the compose file; start, stop, restart, pull (`docker:manage`) and down
  (`docker:admin`, asks). With `docker:admin`, outside read-only mode and when `GET /compose` says the compose CLI works
  on the server: **New stack** (a name matching `^[a-z0-9][a-z0-9_-]{0,62}$` and a monospace YAML editor, Tab inserts two
  spaces; **Save** or **Save and deploy**), and on a stack that has a file **Edit**, **Deploy** (asks, with a "pull
  images" switch), **Down** (asks, with a "remove volumes" switch; a stack without a file keeps the Engine API down) and
  **Delete file** (only while the stack is down, asks). Compose's refusal of a file (400) is shown under the editor and
  the text is kept. A `stack-up` operation shows the compose output (`log`, followed automatically, the last line as the
  status), from `docker:operation` events with `/operations/:id` polled every 2 s as the fallback; the list refreshes when
  it ends, and a failed one keeps its log and shows its error. When compose is not available a banner shows the
  server's reason (the CLI was not found, no `composeRoots`) with the settings link for viewers who may open them.
- **Images**: pull (a field and the operation's progress, from `docker:operation` events with `/operations/:id` polled every
  2 s as the fallback), remove and prune (`docker:admin`, ask).
- **Volumes**, **Networks**: create, remove, prune (`docker:admin`; built-in networks cannot be removed).
- **Registries** (only with `docker:admin`; `?tab=registries` falls back to the Overview without it): the logins of private
  registries (server, username, added by, updated). **Add registry** and **Edit** check the login on the engine
  ("Test and save"; the engine's refusal is shown in the form); passwords are write-only (never listed, never pre-filled,
  an empty password on an edit keeps the current one); **Test** re-checks a stored login; **Remove** asks. Read-only mode
  shows the list only.
- **System**: engine information, disk usage with reclaimable sizes, recent events (1, 6 or 24 hours).
- **Overview card** (of the Console's Overview page): running / total containers of the default host, CPU and memory of the last hour as sparklines, the unhealthy and restarting ones; opens the page. **Needs attention** lists unhealthy containers and the ones killed for memory in the last 24 hours, each linking to the container.

Nothing a viewer may not do is shown: no action without its permission, none at all when the plugin is read-only
(`readOnly` of `GET /hosts`), none on a protected container. The server enforces the same rules. An unreachable host shows
the server's `cannot reach Docker at …` text and a retry button. Texts in the Console's 11 languages (`messages.<code>.ts`).

REST calls (all under `/api/v1/qcli/docker`, every one with `?host=` for a host other than the default): see `src/api.ts`,
one typed function per route. The compose routes (`GET /compose`, `PUT /admin/stacks/:name/compose`,
`POST /admin/stacks/:name/up`, `POST /admin/stacks/:name/down` with `{ volumes }`, `DELETE /admin/stacks/:name/compose`)
are section 12 of the contract.

```bash
npm run build -w modules/docker   # dist/extension.js, dist/extension.css (xterm bundled in)
npm test -- modules/docker
```

The servers' packages copy `dist/` at build time from the npm package or, in a workspace checkout, from a sibling
`../qodalis-console/modules/docker/dist`.
