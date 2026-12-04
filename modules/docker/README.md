# @qodalis/console-module-docker

The Docker page of Qodalis Console (the Qodalis CLI servers' admin UI), a [Console extension](../../docs/extensions.md)
built with the kit. The servers' Docker plugins (Node `@qodalis/cli-server-plugin-docker`, Python
`qodalis-cli-server-plugin-docker`, .NET `Qodalis.Cli.Plugin.Docker`) embed its build and register it (id `docker`,
group Operations, order 20, permission `docker:read`, widget `overview`). The contract between the page and the plugins is
`web-cli/docs/superpowers/specs/2026-12-04-docker-plugin-design.md`.

Tabs (`?tab=`), a host picker when there is more than one Docker host (`?host=`):

- **Containers**: name, image, state, status, health, ports, stack, CPU and memory (`/stats`, refreshed every 5 s), a
  search field and a "show stopped" switch; start, stop, restart (`docker:manage`), pause, unpause, kill (asks) and remove
  (`docker:admin`, asks; a running container is force-removed). A container (`?container=`) opens its **Summary**
  (ports, mounts, networks, environment: values of secret-like names arrive masked from the server), **Logs** (last 100 to
  2000 lines, follow by polling `?since=` every 2 s, wrap, copy), **Stats** (CPU and memory line charts from `/stats` polled
  every 3 s, network, disk I/O, processes), **Run command** and **Terminal** (`docker:exec`; an xterm terminal on
  `/ws/v1/qcli/docker/exec`, opened with the kit's ticketed socket). Neither is offered for a protected container.
- **Stacks** (Compose projects): state, containers, services; a stack (`?stack=`) shows its containers and the compose file;
  start, stop, restart, pull (`docker:manage`) and down (`docker:admin`, asks).
- **Images**: pull (a field and the operation's progress, from `docker:operation` events with `/operations/:id` polled every
  2 s as the fallback), remove and prune (`docker:admin`, ask).
- **Volumes**, **Networks**: create, remove, prune (`docker:admin`; built-in networks cannot be removed).
- **System**: engine information, disk usage with reclaimable sizes, recent events (1, 6 or 24 hours).
- **Overview card**: running / total containers of the default host and the unhealthy ones; opens the page.

Nothing a viewer may not do is shown: no action without its permission, none at all when the plugin is read-only
(`readOnly` of `GET /hosts`), none on a protected container. The server enforces the same rules. An unreachable host shows
the server's `cannot reach Docker at …` text and a retry button. Texts in the Console's 11 languages (`messages.<code>.ts`).

REST calls (all under `/api/v1/qcli/docker`, every one with `?host=` for a host other than the default): see `src/api.ts`,
one typed function per route.

```bash
npm run build -w modules/docker   # dist/extension.js, dist/extension.css (xterm bundled in)
npm test -- modules/docker
```

The servers' packages copy `dist/` at build time from the npm package or, in a workspace checkout, from a sibling
`../qodalis-console/modules/docker/dist`.
