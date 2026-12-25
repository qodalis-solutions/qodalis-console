import { json, type FakeServer } from '@qodalis/console-kit/testing';
import type { ComposeInfo, Container, ContainerSpec, EventsSummary, HistoryPoint, Host, Image, Network, Operation, Registry, SpecAnswer, Stack, Stats, StatsHistory, Volume } from '../api';

export const container = (name: string, extra: Partial<Container> = {}): Container => ({
  id: `${name}0123456789abcdef0123456789abcdef0123456789abcdef0123456789ab`.slice(0, 64),
  shortId: `${name}0123456789ab`.slice(0, 12),
  name,
  image: `${name}:latest`,
  imageId: 'sha256:abc',
  state: 'running',
  status: 'Up 2 hours',
  health: null,
  createdAt: '2026-12-04T08:00:00Z',
  ports: [{ ip: '0.0.0.0', private: 80, public: 8080, type: 'tcp' }],
  stack: null,
  service: null,
  labels: {},
  protected: false,
  ...extra,
});

export const WEB = container('web', { health: 'healthy', stack: 'shop', service: 'web' });
export const DB = container('db', { image: 'postgres:17', health: 'unhealthy', ports: [{ private: 5432, type: 'tcp' }], stack: 'shop', service: 'db' });
export const OLD = container('old', { state: 'exited', status: 'Exited (0) 3 days ago', ports: [] });
export const KEEP = container('keeper', { protected: true, ports: [] });

const MIB = 1024 * 1024;
/** A history sample: `[t, cpu %, memory, limit, rx, tx, block read, block write]`. */
export const point = (t: number, cpu: number, memMiB: number, rx = 0, tx = 0, read = 0, write = 0): HistoryPoint => [t, cpu, memMiB * MIB, 512 * MIB, rx, tx, read, write];

/** Five samples 30 seconds apart: web is busy, db is heavier on memory; web's network counter resets at the fourth. */
export const HISTORY_FROM = 1796400000;
const at = (i: number) => HISTORY_FROM + i * 30;
const WEB_POINTS = [point(at(0), 1, 60, 1000, 500, 0, 0), point(at(1), 3, 62, 4000, 1500, 0, 4096), point(at(2), 2, 61, 7000, 2500, 0, 8192), point(at(3), 5, 64, 100, 50, 0, 8192), point(at(4), 4, 63, 3100, 1050, 0, 12288)];
const DB_POINTS = [point(at(0), 0.5, 200), point(at(1), 0.7, 210), point(at(2), 0.6, 220), point(at(3), 0.9, 230), point(at(4), 0.8, 240)];
const sumPoints = (all: HistoryPoint[][]): HistoryPoint[] => all[0].map((p, i) => [p[0], ...[1, 2, 3, 4, 5, 6, 7].map(k => (k === 3 ? 0 : all.reduce((sum, series) => sum + series[i][k], 0)))] as HistoryPoint);

export const HISTORY: StatsHistory = {
  host: 'local', enabled: true, intervalSeconds: 30, from: HISTORY_FROM, to: at(4), step: 30,
  series: [{ id: WEB.id, name: 'web', points: WEB_POINTS }, { id: DB.id, name: 'db', points: DB_POINTS }],
  totals: sumPoints([WEB_POINTS, DB_POINTS]),
};
export const HISTORY_OFF: StatsHistory = { ...HISTORY, enabled: false, intervalSeconds: 0, series: [], totals: [] };

const HOUR_ZERO = { start: 0, stop: 0, die: 0, oom: 0, restart: 0, health_status: 0 };
/** Events of the last 24 hours: the current hour is `EVENTS_NOW_HOUR`; db died, restarted and was killed for memory. */
export const EVENTS_NOW_HOUR = 1796385600;
export const EVENTS_SUMMARY: EventsSummary = {
  host: 'local', hours: 24, from: EVENTS_NOW_HOUR - 23 * 3600, to: EVENTS_NOW_HOUR + 3600, step: 3600,
  actions: ['start', 'stop', 'die', 'oom', 'restart', 'health_status'],
  buckets: Array.from({ length: 24 }, (_, i) => ({ t: EVENTS_NOW_HOUR - (23 - i) * 3600, ...HOUR_ZERO, ...(i === 21 ? { start: 2, die: 1, restart: 1 } : {}), ...(i === 22 ? { die: 2, oom: 2, health_status: 3 } : {}) })),
  containers: [
    { id: DB.id, name: 'db', start: 1, stop: 0, die: 3, oom: 2, restart: 1, health_status: 3 },
    { id: WEB.id, name: 'web', start: 1, stop: 0, die: 0, oom: 0, restart: 0, health_status: 0 },
  ],
};

export const IMAGES: Image[] = [
  { id: 'sha256:aaa', shortId: 'aaa111', tags: ['nginx:latest'], sizeBytes: 150 * 1024 * 1024, createdAt: '2026-12-01T10:00:00Z', containers: 1, dangling: false },
  { id: 'sha256:bbb', shortId: 'bbb222', tags: [], sizeBytes: 5 * 1024 * 1024, createdAt: '2026-11-01T10:00:00Z', containers: 0, dangling: true },
  { id: 'sha256:ccc', shortId: 'ccc333', tags: ['redis:7'], sizeBytes: 110 * 1024 * 1024, createdAt: '2026-11-10T10:00:00Z', containers: 0, dangling: false },
];

export const STACKS: Stack[] = [
  { name: 'shop', state: 'partial', containers: 2, running: 2, services: ['web', 'db'], workingDir: '/srv/shop', configFiles: ['/srv/shop/compose.yaml'], composeFile: '/srv/shop/compose.yaml', editable: true },
];

export const DOWN_STACK: Stack = { name: 'blog', state: 'down', containers: 0, running: 0, services: [], workingDir: null, configFiles: [], composeFile: '/srv/blog/compose.yaml', editable: true };

export const RUNNING_STACK: Stack = { name: 'api', state: 'running', containers: 2, running: 2, services: ['app', 'cache'], workingDir: '/srv/api', configFiles: ['/srv/api/compose.yaml'], composeFile: '/srv/api/compose.yaml', editable: true };
export const PARTIAL_STACK: Stack = { name: 'mixed', state: 'partial', containers: 2, running: 1, services: ['web', 'worker'], workingDir: '/srv/mixed', configFiles: ['/srv/mixed/compose.yaml'], composeFile: '/srv/mixed/compose.yaml', editable: true };
export const STOPPED_STACK: Stack = { name: 'batch', state: 'stopped', containers: 2, running: 0, services: ['job', 'db'], workingDir: '/srv/batch', configFiles: ['/srv/batch/compose.yaml'], composeFile: '/srv/batch/compose.yaml', editable: true };
export const UNEDITABLE_STACK: Stack = {
  name: 'x', state: 'running', containers: 1, running: 1, services: ['x'], workingDir: '/opt/x', configFiles: ['/opt/x/compose.yaml'], composeFile: null,
  editable: false, reason: 'the compose file of stack x is outside the compose folders (composeRoots)',
};

export const COMPOSE: ComposeInfo = { available: true, version: '2.29.7', roots: ['/srv'], bindMounts: ['/srv'], allowPrivileged: false };

export const VOLUMES: Volume[] = [
  { name: 'pgdata', driver: 'local', mountpoint: '/var/lib/docker/volumes/pgdata/_data', createdAt: '2026-11-20T10:00:00Z', labels: {}, stack: 'shop', inUse: true },
  { name: 'scratch', driver: 'local', mountpoint: '/var/lib/docker/volumes/scratch/_data', createdAt: '2026-11-25T10:00:00Z', labels: {}, stack: null, inUse: false },
];

export const NETWORKS: Network[] = [
  { id: 'n1', shortId: 'n1', name: 'bridge', driver: 'bridge', scope: 'local', internal: false, createdAt: null, subnets: ['172.17.0.0/16'], containers: 1, stack: null, builtin: true },
  { id: 'n2', shortId: 'n2', name: 'shop_default', driver: 'bridge', scope: 'local', internal: false, createdAt: '2026-11-20T10:00:00Z', subnets: ['172.20.0.0/16'], containers: 2, stack: 'shop', builtin: false },
  { id: 'n3', shortId: 'n3', name: 'spare', driver: 'bridge', scope: 'local', internal: false, createdAt: '2026-11-26T10:00:00Z', subnets: ['172.21.0.0/16'], containers: 0, stack: null, builtin: false },
];

export const REGISTRIES: Registry[] = [
  { server: 'ghcr.io', username: 'octo', addedBy: 'admin', addedAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-02T10:00:00Z' },
];

export const operation = (extra: Partial<Operation> = {}): Operation => ({
  id: 'op1', kind: 'pull', title: 'Pull nginx:latest', state: 'running', startedAt: '2026-12-04T10:00:00Z',
  progress: { current: 0, total: 100 * 1024 * 1024 }, host: 'local', ...extra,
});

/** The spec the fake server answers for a container: the web container's configuration as a person wrote it. */
export const WEB_SPEC: ContainerSpec = {
  name: 'web',
  image: 'nginx:latest',
  env: ['MODE=prod', 'DB_PASSWORD=••••••'],
  ports: [{ private: 80, public: 8080, ip: '0.0.0.0' }],
  mounts: [{ type: 'volume', source: 'pgdata', destination: '/data' }, { type: 'bind', source: '/srv/www', destination: '/usr/share/nginx/html', readOnly: true }],
  restartPolicy: 'unless-stopped',
  memoryBytes: 536870912,
  healthcheck: { test: ['CMD-SHELL', 'curl -f http://localhost/ || exit 1'], intervalSeconds: 30, timeoutSeconds: 5, retries: 3 },
  privileged: true,
};

export const containerOp = (extra: Partial<Operation> = {}): Operation => ({
  id: 'cop1', kind: 'container-create', title: 'Create web2', state: 'running', startedAt: '2026-12-04T10:00:00Z', progress: null, message: 'creating web2', host: 'local', ...extra,
});

/** A page of `rows` as the plugin answers one: `page` (1-based) and `size` of the query; without `page` the old `{ host, <key>: rows }`. */
export function pageOf<T>(host: string, key: string, rows: T[], query: URLSearchParams, oldShape = false): Record<string, unknown> {
  if (oldShape || !query.get('page')) return { host, [key]: rows };
  const size = Number(query.get('size') ?? 20);
  const page = Number(query.get('page'));
  return { host, items: rows.slice((page - 1) * size, page * size), total: rows.length };
}

const has = (q: string | null, ...values: Array<string | null | undefined>) => !q?.trim() || values.some(v => v?.toLowerCase().includes(q.trim().toLowerCase()));

export interface Calls {
  list: Array<{ method: string; path: string; body?: unknown }>;
  /** The calls to a route (`GET /containers`) */
  to(method: string, route: string): Array<{ path: string; body?: unknown }>;
}

export interface Options {
  hosts?: Host[];
  readOnly?: boolean;
  containers?: Container[];
  logs?: (query: URLSearchParams) => Array<{ stream: 'stdout' | 'stderr'; time: string; text: string }>;
  operations?: Operation[];
  /** `GET /compose` (default: available) */
  compose?: ComposeInfo;
  /** `GET /stacks` (default: the shop stack) */
  stacks?: Stack[];
  /** `GET /operations/:id` */
  operationById?: (id: string) => Operation;
  /** `GET /admin/containers/:name/spec`, by container name (default: the web spec, editable unless stack or protected) */
  specs?: Record<string, Partial<SpecAnswer>>;
  /** `GET /admin/registries` (default: ghcr.io); the fake keeps the list across add, update and remove */
  registries?: Registry[];
  /** `POST` and `PUT /admin/registries` answer 400 `login to <server> failed: unauthorized` */
  registryLoginFails?: boolean;
  /** `POST /admin/registries/:server/test` answers `ok: false` */
  registryTestFails?: boolean;
  /** `GET /stacks/:name/logs` */
  stackLogs?: Array<{ container: string; service: string; stream: 'stdout' | 'stderr'; time?: string; text: string }>;
  images?: Image[];
  volumes?: Volume[];
  networks?: Network[];
  events?: Array<{ time: string; type: string; action: string; id: string; name: string; attributes: Record<string, string> }>;
  /** `GET /stats/history` (default: `HISTORY`; the sampler off: `HISTORY_OFF`) */
  history?: StatsHistory;
  /** `GET /events/summary` (default: `EVENTS_SUMMARY`) */
  eventsSummary?: EventsSummary;
  /** A server that does not page yet: the lists answer the old `{ host, <key>: [...] }` and ignore `page`, `size` and `q` */
  oldServer?: boolean;
  /** Route (`GET /containers`) → answer, tried before the defaults */
  override?: Record<string, (path: string, init?: RequestInit) => Response>;
}

const LOCAL: Host = { name: 'local', endpoint: 'unix:///var/run/docker.sock', default: true, reachable: true, version: '27.3.1', containers: 3, running: 2 };

/** A fake Docker plugin: the routes of the contract answered from the fixtures, every call recorded. */
export function dockerServer(options: Options = {}): { server: FakeServer; calls: Calls } {
  const containers = options.containers ?? [WEB, DB, OLD];
  const list: Calls['list'] = [];
  const registries = [...(options.registries ?? REGISTRIES)];
  const server: FakeServer = (path, init) => {
    const url = new URL(path, 'http://server');
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : undefined;
    list.push({ method, path, body });
    const route = url.pathname.replace('/api/v1/qcli/docker', '');
    const key = `${method} ${route}`;
    const own = options.override?.[key];
    if (own) return own(path, init);
    const host = url.searchParams.get('host') ?? 'local';
    const find = (ref: string) => containers.find(c => c.id === ref || c.name === ref);
    let m: RegExpMatchArray | null;
    if (key === 'GET /hosts') return json({ hosts: options.hosts ?? [LOCAL], readOnly: options.readOnly ?? false });
    const query = url.searchParams;
    const old = options.oldServer ?? false;
    if (key === 'GET /containers') {
      const wanted = containers.filter(c => (query.get('all') !== 'false' || ['running', 'restarting', 'paused'].includes(c.state)) && (!query.get('state') || c.state === query.get('state')) && (!query.get('stack') || c.stack === query.get('stack')) && has(query.get('q'), c.name, c.image, c.id, c.stack, c.status));
      return json(pageOf(host, 'containers', old ? containers : wanted, query, old));
    }
    if (key === 'GET /stats/history') return json({ ...(options.history ?? HISTORY), host });
    if (key === 'GET /events/summary') return json({ ...(options.eventsSummary ?? EVENTS_SUMMARY), host });
    if (key === 'GET /stats') return json({ host, at: '2026-12-04T10:00:00Z', stats: containers.filter(c => c.state === 'running' && (old || !query.get('ids') || query.get('ids')!.split(',').includes(c.id))).map((c, i): Stats => ({ id: c.id, name: c.name, cpuPercent: 1.5 + i, memoryBytes: (64 + i) * 1024 * 1024, memoryLimitBytes: 512 * 1024 * 1024, memoryPercent: 12.5, netRxBytes: 1024, netTxBytes: 2048, blockReadBytes: 0, blockWriteBytes: 4096, pids: 5 })) });
    if ((m = route.match(/^\/containers\/([^/]+)\/logs$/)) && method === 'GET') {
      return json({ host, lines: options.logs ? options.logs(url.searchParams) : [{ stream: 'stdout', time: '2026-12-04T10:00:01.100Z', text: 'listening on :80' }] });
    }
    if ((m = route.match(/^\/containers\/([^/]+)\/(start|stop|restart|kill|pause|unpause)$/)) && method === 'POST') {
      const c = find(decodeURIComponent(m[1]));
      return c ? json({ ok: true, container: c }) : json({ error: 'no such container' }, 404);
    }
    if ((m = route.match(/^\/containers\/([^/]+)$/)) && method === 'GET') {
      const c = find(decodeURIComponent(m[1]));
      if (!c) return json({ error: 'no such container' }, 404);
      return json({ host, container: { ...c, command: ['nginx', '-g', 'daemon off;'], env: ['PATH=/usr/bin', 'DB_PASSWORD=••••••'], mounts: [{ type: 'volume', source: 'pgdata', destination: '/var/lib/postgresql/data', rw: true }], networks: [{ name: 'shop_default', ip: '172.20.0.2', gateway: '172.20.0.1', mac: '02:42:ac:14:00:02' }], restartPolicy: 'unless-stopped', startedAt: '2026-12-04T08:00:05Z', finishedAt: null, exitCode: 0, restartCount: 1, platform: 'linux' } });
    }
    if ((m = route.match(/^\/admin\/containers\/([^/]+)\/spec$/)) && method === 'GET') {
      const c = find(decodeURIComponent(m[1]));
      if (!c) return json({ error: 'no such container' }, 404);
      const reason = c.protected ? `container ${c.name} is protected` : c.stack ? `container ${c.name} belongs to stack ${c.stack}; change the stack's compose file` : undefined;
      return json({ host, spec: { ...WEB_SPEC, name: c.name }, stack: c.stack, ...(c.stack ? { stackEditable: true } : {}), editable: !reason, ...(reason ? { reason } : {}), ...options.specs?.[c.name] });
    }
    if (key === 'GET /admin/registries') return json({ registries: [...registries].sort((a, b) => a.server.localeCompare(b.server)) });
    if (key === 'POST /admin/registries') {
      const input = body as { server: string; username: string };
      if (options.registryLoginFails) return json({ error: `login to ${input.server} failed: unauthorized` }, 400);
      if (registries.some(r => r.server === input.server)) return json({ error: `registry ${input.server} already exists` }, 409);
      const registry: Registry = { server: input.server, username: input.username, addedBy: 'admin', addedAt: '2026-12-05T10:00:00Z', updatedAt: '2026-12-05T10:00:00Z' };
      registries.push(registry);
      return json({ registry }, 201);
    }
    if ((m = route.match(/^\/admin\/registries\/([^/]+)\/test$/)) && method === 'POST') {
      return options.registryTestFails ? json({ ok: false, message: 'unauthorized: incorrect username or password' }) : json({ ok: true, message: 'Login Succeeded' });
    }
    if ((m = route.match(/^\/admin\/registries\/([^/]+)$/)) && method === 'PUT') {
      const server = decodeURIComponent(m[1]);
      const at = registries.findIndex(r => r.server === server);
      if (at === -1) return json({ error: `no such registry: ${server}` }, 404);
      if (options.registryLoginFails) return json({ error: `login to ${server} failed: unauthorized` }, 400);
      const input = body as { username?: string };
      registries[at] = { ...registries[at], ...(input.username ? { username: input.username } : {}), updatedAt: '2026-12-05T11:00:00Z' };
      return json({ registry: registries[at] });
    }
    if ((m = route.match(/^\/admin\/registries\/([^/]+)$/)) && method === 'DELETE') {
      const server = decodeURIComponent(m[1]);
      const at = registries.findIndex(r => r.server === server);
      if (at !== -1) registries.splice(at, 1);
      return json({ ok: true });
    }
    if ((m = route.match(/^\/admin\/networks\/([^/]+)\/(connect|disconnect)$/)) && method === 'POST') return json({ ok: true });
    if (key === 'POST /admin/containers') return json({ operation: containerOp() }, 202);
    if ((m = route.match(/^\/admin\/containers\/([^/]+)$/)) && method === 'PUT') return json({ operation: containerOp({ kind: 'container-update', title: `Update ${decodeURIComponent(m[1])}` }) }, 202);
    if ((m = route.match(/^\/admin\/containers\/([^/]+)$/)) && method === 'DELETE') return json({ ok: true });
    if (key === 'POST /exec/web' || (route.startsWith('/exec/') && method === 'POST')) return json({ exitCode: 0, stdout: 'hello\n', stderr: '', truncated: false });
    if (key === 'GET /images') return json(pageOf(host, 'images', (options.images ?? IMAGES).filter(i => old || has(query.get('q'), i.id, i.shortId, ...i.tags)), query, old));
    if (key === 'POST /images/pull') return json({ operation: operation() }, 202);
    if (key === 'GET /operations') return json({ operations: options.operations ?? [] });
    if ((m = route.match(/^\/operations\/([^/]+)$/))) return json({ operation: options.operationById ? options.operationById(m[1]) : operation() });
    if ((m = route.match(/^\/admin\/images\/([^/]+)$/)) && method === 'DELETE') return json({ ok: true, untagged: [], deleted: [] });
    if (key === 'POST /admin/images/prune') return json({ removed: ['sha256:bbb'], reclaimedBytes: 5 * 1024 * 1024 });
    const stacks = options.stacks ?? STACKS;
    if (key === 'GET /compose') return json(options.compose ?? COMPOSE);
    if (key === 'GET /stacks') return json(pageOf(host, 'stacks', stacks.filter(s => old || has(query.get('q'), s.name, ...s.services)), query, old));
    if ((m = route.match(/^\/stacks\/([^/]+)\/logs$/)) && method === 'GET') {
      return json({ host, lines: options.stackLogs ?? [
        { container: 'web', service: 'web', stream: 'stdout', time: '2026-12-04T10:00:01.100Z', text: 'listening on :80' },
        { container: 'db', service: 'db', stream: 'stderr', time: '2026-12-04T10:00:02.200Z', text: 'ready to accept connections' },
      ] });
    }
    if ((m = route.match(/^\/stacks\/([^/]+)$/)) && method === 'GET') {
      const stack = stacks.find(s => s.name === decodeURIComponent(m![1])) ?? stacks[0];
      return json({ host, stack, containers: stack.containers ? [WEB, DB] : [], composeFile: stack.composeFile ? { path: stack.composeFile, content: 'services:\n  web:\n    image: nginx\n' } : null });
    }
    if ((m = route.match(/^\/admin\/stacks\/([^/]+)\/compose$/)) && method === 'PUT') {
      const name = decodeURIComponent(m[1]);
      return json({ stack: { ...DOWN_STACK, name }, composeFile: { path: `/srv/${name}/compose.yaml`, content: (body as { content: string }).content } });
    }
    if ((m = route.match(/^\/admin\/stacks\/([^/]+)\/compose$/)) && method === 'DELETE') return json({ ok: true });
    if ((m = route.match(/^\/admin\/stacks\/([^/]+)\/up$/)) && method === 'POST') {
      return json({ operation: operation({ id: 'up1', kind: 'stack-up', title: `Deploy ${decodeURIComponent(m[1])}`, progress: null, log: [] }) }, 202);
    }
    if ((m = route.match(/^\/stacks\/([^/]+)\/(start|stop|restart)$/))) return json({ ok: true, results: [{ container: 'web', ok: true }, { container: 'db', ok: true }] });
    if ((m = route.match(/^\/admin\/stacks\/([^/]+)\/down$/))) return json({ ok: true, removedContainers: ['web', 'db'], removedNetworks: ['shop_default'], errors: [] });
    const volumes = options.volumes ?? VOLUMES;
    if (key === 'GET /volumes') return json(pageOf(host, 'volumes', volumes.filter(v => old || has(query.get('q'), v.name, v.driver, v.stack)), query, old));
    if ((m = route.match(/^\/volumes\/([^/]+)$/)) && method === 'GET') {
      const volume = VOLUMES.find(v => v.name === decodeURIComponent(m![1]));
      if (!volume) return json({ error: 'no such volume' }, 404);
      return json({ host, volume, containers: volume.inUse ? [{ id: DB.id, name: DB.name }] : [] });
    }
    if (key === 'POST /admin/volumes') return json({ volume: VOLUMES[0] }, 201);
    if ((m = route.match(/^\/admin\/volumes\/([^/]+)$/)) && method === 'DELETE') return json({ ok: true });
    const networks = options.networks ?? NETWORKS;
    if (key === 'GET /networks') return json(pageOf(host, 'networks', networks.filter(n => old || has(query.get('q'), n.name, n.id, n.driver, n.stack, ...n.subnets)), query, old));
    if ((m = route.match(/^\/networks\/([^/]+)$/)) && method === 'GET') {
      const network = NETWORKS.find(n => n.id === decodeURIComponent(m![1]) || n.name === decodeURIComponent(m![1]));
      if (!network) return json({ error: 'no such network' }, 404);
      const attached = network.containers === 0 ? [] : [WEB, DB].slice(0, network.containers).map((c, i) => ({ id: c.id, name: c.name, ip: `172.20.0.${i + 2}` }));
      return json({ host, network, containers: attached });
    }
    if (key === 'POST /admin/networks') return json({ network: NETWORKS[1] }, 201);
    if ((m = route.match(/^\/admin\/networks\/([^/]+)$/)) && method === 'DELETE') return json({ ok: true });
    if (key === 'GET /info') return json({ host, version: '27.3.1', apiVersion: '1.47', os: 'Ubuntu 24.04', kernel: '6.8.0', arch: 'x86_64', cpus: 8, memoryBytes: 16 * 1024 ** 3, name: 'dockerhost', storageDriver: 'overlay2', rootDir: '/var/lib/docker', containers: { total: 3, running: 2, paused: 0, stopped: 1 }, images: 2 });
    if (key === 'GET /df') {
      const u = (count: number, sizeBytes: number, reclaimableBytes: number) => ({ count, sizeBytes, reclaimableBytes });
      return json({ host, images: u(2, 155 * 1024 * 1024, 5 * 1024 * 1024), containers: u(3, 1024, 0), volumes: u(1, 10 * 1024 * 1024, 0), buildCache: u(0, 0, 0) });
    }
    if (key === 'GET /events') {
      const events = options.events ?? [{ time: '2026-12-04T10:00:00Z', type: 'container', action: 'start', id: 'abc', name: 'web', attributes: {} }];
      return json(pageOf(host, 'events', events.filter(e => !query.get('type') || e.type === query.get('type')), query, old));
    }
    return json({ error: `no route ${key}` }, 404);
  };
  const calls: Calls = {
    list,
    to: (method, route) => list.filter(c => c.method === method && c.path.split('?')[0] === `/api/v1/qcli/docker${route}`).map(({ path, body }) => ({ path, body })),
  };
  return { server, calls };
}

export { LOCAL };
