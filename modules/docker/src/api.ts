import { ApiError, fetchAllPages, pageOrSlice, type ExtensionApi, type PagedAnswer } from '@qodalis/console-kit';

/**
 * The Docker plugin's REST API (`/api/v1/qcli/docker`, contract: web-cli docs/superpowers/specs/2026-12-04-docker-plugin-design.md,
 * section 4). Every route takes `?host=<name>`; none means the default host (`local`). Times are ISO 8601 UTC or null,
 * sizes are bytes.
 */
export const API = '/api/v1/qcli/docker';
export const WS_EXEC = '/ws/v1/qcli/docker/exec';

export interface Host {
  name: string;
  endpoint: string;
  default: boolean;
  reachable: boolean;
  error?: string;
  version?: string;
  containers?: number;
  running?: number;
}

export type ContainerState = 'created' | 'running' | 'paused' | 'restarting' | 'removing' | 'exited' | 'dead';
export type Health = 'healthy' | 'unhealthy' | 'starting' | null;

export interface PortMapping {
  ip?: string;
  private: number;
  public?: number;
  type: string;
}

export interface Container {
  id: string;
  shortId: string;
  name: string;
  image: string;
  imageId: string;
  state: ContainerState;
  status: string;
  health: Health;
  createdAt: string | null;
  ports: PortMapping[];
  stack: string | null;
  service: string | null;
  labels: Record<string, string>;
  protected: boolean;
}

export interface Mount {
  type: string;
  source: string;
  destination: string;
  rw: boolean;
}

export interface ContainerNetwork {
  name: string;
  ip: string;
  gateway: string;
  mac: string;
}

export interface ContainerDetail extends Container {
  command: string[];
  env: string[];
  mounts: Mount[];
  networks: ContainerNetwork[];
  restartPolicy: string;
  startedAt: string | null;
  finishedAt: string | null;
  exitCode: number | null;
  restartCount: number;
  platform: string;
}

export interface LogLine {
  stream: 'stdout' | 'stderr';
  time?: string;
  text: string;
}

export interface Stats {
  id: string;
  name: string;
  cpuPercent: number;
  memoryBytes: number;
  memoryLimitBytes: number;
  memoryPercent: number;
  netRxBytes: number;
  netTxBytes: number;
  blockReadBytes: number;
  blockWriteBytes: number;
  pids: number;
}

export interface Image {
  id: string;
  shortId: string;
  tags: string[];
  sizeBytes: number;
  createdAt: string | null;
  containers: number;
  dangling: boolean;
}

export type StackState = 'running' | 'partial' | 'stopped' | 'down';

export interface Stack {
  name: string;
  state: StackState;
  containers: number;
  running: number;
  services: string[];
  workingDir: string | null;
  configFiles: string[];
  /** The compose file the plugin found for the stack (section 12), null when none. */
  composeFile: string | null;
  /** Whether the Console may edit and deploy the stack's compose file; `reason` says why not. */
  editable: boolean;
  reason?: string;
}

export interface Volume {
  name: string;
  driver: string;
  mountpoint: string;
  createdAt: string | null;
  labels: Record<string, string>;
  stack: string | null;
  inUse: boolean;
}

export interface Network {
  id: string;
  shortId: string;
  name: string;
  driver: string;
  scope: string;
  internal: boolean;
  createdAt: string | null;
  subnets: string[];
  containers: number;
  stack: string | null;
  builtin: boolean;
}

export interface Operation {
  id: string;
  kind: 'pull' | 'stack-pull' | 'stack-up' | 'container-create' | 'container-update';
  title: string;
  state: 'running' | 'done' | 'failed';
  startedAt: string;
  finishedAt?: string | null;
  progress: { current: number; total: number } | null;
  message?: string;
  error?: string;
  /** `stack-up`: the last 200 lines of the compose CLI's output. */
  log?: string[];
  /** `container-create` / `container-update`: the container as it exists at the end (also after a failed start). */
  result?: { container: Container };
  user?: string;
  host: string;
}

/** `GET /compose`: whether the compose CLI answers on the server and the folders compose files live in. */
export interface ComposeInfo {
  available: boolean;
  version?: string;
  roots: string[];
  error?: string;
  /** Host folders a created or edited container may bind-mount (section 13); missing on an older server. */
  bindMounts?: string[];
  /** Whether `privileged`, `capAdd`, `devices` and the other host-power settings are allowed (section 13). */
  allowPrivileged?: boolean;
}

export type PullPolicy = 'missing' | 'always' | 'never';
export type MountType = 'volume' | 'bind' | 'tmpfs';

/** The configuration of a container as a person writes it (contract section 13); every field but `image` is optional. */
export interface ContainerSpec {
  name?: string;
  image: string;
  command?: string[];
  entrypoint?: string[];
  workdir?: string;
  user?: string;
  hostname?: string;
  domainname?: string;
  env?: string[];
  labels?: Record<string, string>;
  tty?: boolean;
  openStdin?: boolean;
  ports?: Array<{ private: number; public?: number; ip?: string; type?: 'tcp' | 'udp' | 'sctp' }>;
  publishAll?: boolean;
  mounts?: Array<{ type: MountType; source?: string; destination: string; readOnly?: boolean; tmpfsSizeBytes?: number }>;
  networkMode?: string;
  networks?: Array<{ name: string; aliases?: string[]; ipv4Address?: string; ipv6Address?: string }>;
  dns?: string[];
  dnsSearch?: string[];
  dnsOptions?: string[];
  extraHosts?: string[];
  restartPolicy?: 'no' | 'always' | 'unless-stopped' | 'on-failure';
  maxRetries?: number;
  memoryBytes?: number;
  memoryReservationBytes?: number;
  memorySwapBytes?: number;
  cpus?: number;
  cpuShares?: number;
  cpusetCpus?: string;
  pidsLimit?: number;
  shmSizeBytes?: number;
  ulimits?: Array<{ name: string; soft: number; hard: number }>;
  healthcheck?: { test: string[]; intervalSeconds?: number; timeoutSeconds?: number; startPeriodSeconds?: number; retries?: number };
  stopSignal?: string;
  stopTimeoutSeconds?: number;
  init?: boolean;
  readOnlyRootfs?: boolean;
  autoRemove?: boolean;
  logDriver?: string;
  logOptions?: Record<string, string>;
  sysctls?: Record<string, string>;
  capAdd?: string[];
  capDrop?: string[];
  privileged?: boolean;
  devices?: Array<{ host: string; container?: string; permissions?: string }>;
  securityOpt?: string[];
  pidMode?: string;
  ipcMode?: string;
  usernsMode?: string;
  cgroupnsMode?: string;
  platform?: string;
}

/** `GET /admin/containers/:id/spec`. */
export interface SpecAnswer {
  host: string;
  spec: ContainerSpec;
  stack: string | null;
  editable: boolean;
  reason?: string;
  /** The container belongs to a stack whose compose file the Console manages (edit the stack instead). */
  stackEditable?: boolean;
  /** Editable, but a `docker compose up` of its unmanaged stack will undo the change. */
  warning?: string;
}

/** A private registry's login as the plugin lists it (the password is never answered). */
export interface Registry {
  server: string;
  username: string;
  addedBy: string;
  addedAt: string;
  updatedAt: string;
}

export interface RegistryTest {
  ok: boolean;
  message: string;
}

/** One line of a stack's merged logs. */
export interface StackLogLine {
  container: string;
  service: string;
  stream: 'stdout' | 'stderr';
  time?: string;
  text: string;
}

export interface DockerEvent {
  time: string;
  type: string;
  action: string;
  id: string;
  name: string;
  attributes: Record<string, string>;
}

export interface HostsAnswer {
  hosts: Host[];
  readOnly: boolean;
}

export interface Info {
  host: string;
  version: string;
  apiVersion: string;
  os: string;
  kernel: string;
  arch: string;
  cpus: number;
  memoryBytes: number;
  name: string;
  storageDriver: string;
  rootDir: string;
  containers: { total: number; running: number; paused: number; stopped: number };
  images: number;
}

export interface Usage {
  count: number;
  sizeBytes: number;
  reclaimableBytes: number;
}

export interface DiskUsage {
  host: string;
  images: Usage;
  containers: Usage;
  volumes: Usage;
  buildCache: Usage;
}

/**
 * One sample of a container: `[t, cpuPercent, memoryBytes, memoryLimitBytes, netRxBytes, netTxBytes, blockReadBytes,
 * blockWriteBytes]` (`t` in epoch seconds; the network and block values are the engine's running totals, not rates).
 */
export type HistoryPoint = [number, number, number, number, number, number, number, number];

export interface HistorySeries {
  id: string;
  name: string;
  points: HistoryPoint[];
}

/** `GET /stats/history`: the samples the server keeps in memory (web-cli plugin docker, stats history). */
export interface StatsHistory {
  host: string;
  /** False when the sampler is off (`statsIntervalSeconds` 0): `series` and `totals` are empty. */
  enabled: boolean;
  intervalSeconds: number;
  from: number;
  to: number;
  step: number;
  series: HistorySeries[];
  /** Per bucket over every container of the host (the memory limit is always 0). */
  totals: HistoryPoint[];
}

export type EventAction = 'start' | 'stop' | 'die' | 'oom' | 'restart' | 'health_status';

export interface EventBucket extends Record<EventAction, number> {
  /** Start of the hour, epoch seconds. */
  t: number;
}

export interface EventContainer extends Record<EventAction, number> {
  id: string;
  name: string;
}

/** `GET /events/summary`: counts of container events per hour and per container. */
export interface EventsSummary {
  host: string;
  hours: number;
  from: number;
  to: number;
  step: number;
  actions: EventAction[];
  buckets: EventBucket[];
  containers: EventContainer[];
}

export interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
}

export interface ActionResult {
  ok: boolean;
  container: Container;
}

export interface StackActionResult {
  ok: boolean;
  results: Array<{ container: string; ok: boolean; error?: string }>;
}

export interface PruneResult {
  removed: string[];
  reclaimedBytes?: number;
}

export type ContainerAction = 'start' | 'stop' | 'restart' | 'kill' | 'pause' | 'unpause';
export type StackAction = 'start' | 'stop' | 'restart';

/** Every route takes the host; the default host (no value) is the plugin's `local`. */
function q(host: string | undefined, extra: Record<string, string | number | boolean | undefined> = {}): string {
  const params = new URLSearchParams();
  if (host) params.set('host', host);
  for (const [key, value] of Object.entries(extra)) if (value !== undefined) params.set(key, String(value));
  const text = params.toString();
  return text ? `?${text}` : '';
}
const enc = encodeURIComponent;

// --- read (docker:read)
export const getHosts = (api: ExtensionApi) => api.get<HostsAnswer>(`${API}/hosts`);
export const getInfo = (api: ExtensionApi, host?: string) => api.get<Info>(`${API}/info${q(host)}`);
export const getDiskUsage = (api: ExtensionApi, host?: string) => api.get<DiskUsage>(`${API}/df${q(host)}`);
/** A route a server may not have yet (older server: 404 or 405): null instead of an error. */
async function ifServed<T>(call: Promise<T>): Promise<T | null> {
  try {
    return await call;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 405)) return null;
    throw error;
  }
}
/** The stats history of `[from, to]` (epoch seconds); null on a server without the route. */
export const getStatsHistory = (api: ExtensionApi, host: string | undefined, range: { from: number; to: number; step?: number }) =>
  ifServed(api.get<StatsHistory>(`${API}/stats/history${q(host, { from: range.from, to: range.to, step: range.step })}`));
/** The counts of container events per hour of the last `hours` hours; null on a server without the route. */
export const getEventsSummary = (api: ExtensionApi, host: string | undefined, hours = 24) =>
  ifServed(api.get<EventsSummary>(`${API}/events/summary${q(host, { hours })}`));
/** Page and size of a paged list (1-based page, size 1..100) and its text search. */
export interface PageQuery {
  page?: number;
  size?: number;
  q?: string;
}

const matchesText = (q: string | undefined, ...values: Array<string | null | undefined>): boolean => {
  const needle = (q ?? '').trim().toLowerCase();
  return !needle || values.some(v => typeof v === 'string' && v.toLowerCase().includes(needle));
};

/**
 * One page of a list the server pages (`{ host, items, total }`, filters run on the server). A server that does not page yet
 * answers the old `{ host, <key>: [...] }` and ignores `page` and `q`: `rows` then turns that answer into the rows that match
 * the filters, which are cut to the page here.
 */
async function getPage<T>(
  api: ExtensionApi,
  route: string,
  host: string | undefined,
  query: PageQuery,
  extra: Record<string, string | number | boolean | undefined>,
  rows: (answer: never) => T[],
): Promise<PagedAnswer<T>> {
  const page = query.page ?? 1;
  const size = query.size ?? 20;
  const text = query.q?.trim() || undefined;
  const answer = await api.get<unknown>(`${API}/${route}${q(host, { ...extra, q: text, page, size })}`);
  return pageOrSlice<T>(answer, page, size, rows);
}

/** `since` in seconds (1-86400); newest first, paged; `type` keeps the events of one kind (container, image, ...). */
export const getEvents = (api: ExtensionApi, host: string | undefined, since = 3600, query: PageQuery & { type?: string } = {}) =>
  getPage<DockerEvent>(api, 'events', host, query, { since, type: query.type }, (a: { events: DockerEvent[] }) => (a.events ?? []).filter(e => !query.type || e.type === query.type));
export interface ContainerQuery extends PageQuery {
  all?: boolean;
  stack?: string;
  state?: ContainerState;
}
export const getContainers = (api: ExtensionApi, host: string | undefined, query: ContainerQuery = {}) =>
  getPage<Container>(api, 'containers', host, query, { all: query.all ?? true, stack: query.stack, state: query.state }, (a: { containers: Container[] }) =>
    (a.containers ?? []).filter(c => (!query.state || c.state === query.state) && matchesText(query.q, c.name, c.image, c.id, c.stack, c.status)),
  );
/** Every container (pages of 100), for the pickers that need the whole set. */
export const getAllContainers = (api: ExtensionApi, host?: string, query: ContainerQuery = {}) =>
  fetchAllPages(({ page, size }) => getContainers(api, host, { ...query, page, size }));
export const getContainer = (api: ExtensionApi, id: string, host?: string) =>
  api.get<{ host: string; container: ContainerDetail }>(`${API}/containers/${enc(id)}${q(host)}`);
/** `since` is an ISO time: only lines after it (the follow loop's cursor). */
export const getLogs = (api: ExtensionApi, id: string, host?: string, options: { tail?: number; since?: string; timestamps?: boolean } = {}) =>
  api.get<{ host: string; lines: LogLine[] }>(
    `${API}/containers/${enc(id)}/logs${q(host, { tail: options.tail ?? 100, since: options.since, timestamps: options.timestamps ?? true })}`,
  );
/** Without `ids`, every running container. */
export const getStats = (api: ExtensionApi, host?: string, ids?: string[]) =>
  api.get<{ host: string; at: string; stats: Stats[] }>(`${API}/stats${q(host, { ids: ids?.length ? ids.join(',') : undefined })}`);
/** The logs of every container of the stack, merged by time; `tail` 1-2000 per container (default 100). */
export const getStackLogs = (api: ExtensionApi, name: string, host?: string, options: { tail?: number; since?: string } = {}) =>
  api.get<{ host: string; lines: StackLogLine[] }>(`${API}/stacks/${enc(name)}/logs${q(host, { tail: options.tail ?? 100, since: options.since })}`);
export const getImages = (api: ExtensionApi, host?: string, query: PageQuery = {}) =>
  getPage<Image>(api, 'images', host, query, {}, (a: { images: Image[] }) => (a.images ?? []).filter(i => matchesText(query.q, i.id, i.shortId, ...i.tags)));
export const getAllImages = (api: ExtensionApi, host?: string) => fetchAllPages(({ page, size }) => getImages(api, host, { page, size }));
export const getStacks = (api: ExtensionApi, host?: string, query: PageQuery = {}) =>
  getPage<Stack>(api, 'stacks', host, query, {}, (a: { stacks: Stack[] }) => (a.stacks ?? []).filter(s => matchesText(query.q, s.name, ...s.services)));
export const getAllStacks = (api: ExtensionApi, host?: string) => fetchAllPages(({ page, size }) => getStacks(api, host, { page, size }));
export const getStack = (api: ExtensionApi, name: string, host?: string) =>
  api.get<{ host: string; stack: Stack; containers: Container[]; composeFile: { path: string; content: string } | null }>(
    `${API}/stacks/${enc(name)}${q(host)}`,
  );
export const getCompose = (api: ExtensionApi, host?: string) => api.get<ComposeInfo>(`${API}/compose${q(host)}`);
export const getVolumes = (api: ExtensionApi, host?: string, query: PageQuery = {}) =>
  getPage<Volume>(api, 'volumes', host, query, {}, (a: { volumes: Volume[] }) => (a.volumes ?? []).filter(v => matchesText(query.q, v.name, v.driver, v.stack)));
export const getAllVolumes = (api: ExtensionApi, host?: string) => fetchAllPages(({ page, size }) => getVolumes(api, host, { page, size }));
export const getVolume = (api: ExtensionApi, name: string, host?: string) =>
  api.get<{ host: string; volume: Volume; containers: Array<{ id: string; name: string }> }>(`${API}/volumes/${enc(name)}${q(host)}`);
export const getNetworks = (api: ExtensionApi, host?: string, query: PageQuery = {}) =>
  getPage<Network>(api, 'networks', host, query, {}, (a: { networks: Network[] }) => (a.networks ?? []).filter(n => matchesText(query.q, n.name, n.id, n.driver, n.stack, ...n.subnets)));
export const getAllNetworks = (api: ExtensionApi, host?: string) => fetchAllPages(({ page, size }) => getNetworks(api, host, { page, size }));
export const getNetwork = (api: ExtensionApi, id: string, host?: string) =>
  api.get<{ host: string; network: Network; containers: Array<{ id: string; name: string; ip: string }> }>(`${API}/networks/${enc(id)}${q(host)}`);
export const getOperations = (api: ExtensionApi) => api.get<{ operations: Operation[] }>(`${API}/operations`);
export const getOperation = (api: ExtensionApi, id: string) => api.get<{ operation: Operation }>(`${API}/operations/${enc(id)}`);

// --- manage (docker:manage)
export const containerAction = (api: ExtensionApi, id: string, action: ContainerAction, host?: string) =>
  api.post<ActionResult>(`${API}/containers/${enc(id)}/${action}${q(host)}`);
/** 202: the pull runs in the background; follow the operation. */
export const pullImage = (api: ExtensionApi, image: string, host?: string) =>
  api.post<{ operation: Operation }>(`${API}/images/pull${q(host)}`, { image });
export const stackAction = (api: ExtensionApi, name: string, action: StackAction, host?: string) =>
  api.post<StackActionResult>(`${API}/stacks/${enc(name)}/${action}${q(host)}`);
export const pullStack = (api: ExtensionApi, name: string, host?: string) =>
  api.post<{ operation: Operation }>(`${API}/stacks/${enc(name)}/pull${q(host)}`);

// --- exec (docker:exec)
export const execCommand = (api: ExtensionApi, id: string, body: { command: string[]; user?: string; workdir?: string; timeoutSeconds?: number }, host?: string) =>
  api.post<ExecResult>(`${API}/exec/${enc(id)}${q(host)}`, body);

// --- admin (docker:admin)
export const removeContainer = (api: ExtensionApi, id: string, host?: string, options: { force?: boolean; volumes?: boolean } = {}) =>
  api.del<{ ok: true }>(`${API}/admin/containers/${enc(id)}${q(host, { force: options.force, volumes: options.volumes })}`);
export const pruneContainers = (api: ExtensionApi, host?: string) => api.post<PruneResult>(`${API}/admin/containers/prune${q(host)}`);
export const removeImage = (api: ExtensionApi, id: string, host?: string, force?: boolean) =>
  api.del<{ ok: true; untagged: string[]; deleted: string[] }>(`${API}/admin/images/${enc(id)}${q(host, { force })}`);
export const pruneImages = (api: ExtensionApi, host?: string, all?: boolean) =>
  api.post<PruneResult>(`${API}/admin/images/prune${q(host)}`, all ? { all: true } : {});
export const createVolume = (api: ExtensionApi, body: { name: string; driver?: string; labels?: Record<string, string> }, host?: string) =>
  api.post<{ volume: Volume }>(`${API}/admin/volumes${q(host)}`, body);
export const removeVolume = (api: ExtensionApi, name: string, host?: string, force?: boolean) =>
  api.del<{ ok: true }>(`${API}/admin/volumes/${enc(name)}${q(host, { force })}`);
export const pruneVolumes = (api: ExtensionApi, host?: string) => api.post<PruneResult>(`${API}/admin/volumes/prune${q(host)}`);
export const createNetwork = (api: ExtensionApi, body: { name: string; driver?: string; internal?: boolean; subnet?: string }, host?: string) =>
  api.post<{ network: Network }>(`${API}/admin/networks${q(host)}`, body);
export const removeNetwork = (api: ExtensionApi, id: string, host?: string) => api.del<{ ok: true }>(`${API}/admin/networks/${enc(id)}${q(host)}`);
export const pruneNetworks = (api: ExtensionApi, host?: string) => api.post<PruneResult>(`${API}/admin/networks/prune${q(host)}`);
/** Without a file the Engine API way; with one (`options`) compose's `down`, `volumes` also removing the stack's volumes. */
export const stackDown = (api: ExtensionApi, name: string, host?: string, options?: { volumes: boolean }) =>
  api.post<{ ok: boolean; removedContainers: string[]; removedNetworks: string[]; errors: string[] }>(
    `${API}/admin/stacks/${enc(name)}/down${q(host)}`,
    options ? { volumes: options.volumes } : undefined,
  );
/** Writes the stack's compose file (a new stack gets `<first root>/<name>/compose.yaml`); 400 carries compose's message. */
export const putStackCompose = (api: ExtensionApi, name: string, content: string, host?: string) =>
  api.put<{ stack: Stack; composeFile: { path: string; content: string } }>(`${API}/admin/stacks/${enc(name)}/compose${q(host)}`, { content });
/** 202: `docker compose up -d` runs in the background (kind `stack-up`); follow the operation's `log`. */
export const stackUp = (api: ExtensionApi, name: string, options: { pull: boolean }, host?: string) =>
  api.post<{ operation: Operation }>(`${API}/admin/stacks/${enc(name)}/up${q(host)}`, { pull: options.pull });
/** Removes the file of a stack that is down. */
export const deleteStackCompose = (api: ExtensionApi, name: string, host?: string) =>
  api.del<{ ok: true }>(`${API}/admin/stacks/${enc(name)}/compose${q(host)}`);

/** The container's configuration as a spec; `editable` false comes with the `reason`. */
export const getContainerSpec = (api: ExtensionApi, id: string, host?: string) =>
  api.get<SpecAnswer>(`${API}/admin/containers/${enc(id)}/spec${q(host)}`);
/** 202: pull, create and start run in the background (kind `container-create`); follow the operation. */
export const createContainer = (api: ExtensionApi, body: { spec: ContainerSpec; start?: boolean; pull?: PullPolicy }, host?: string) =>
  api.post<{ operation: Operation }>(`${API}/admin/containers${q(host)}`, body);
/** 202: an in-place update or a recreate under the same name (kind `container-update`). */
export const updateContainer = (api: ExtensionApi, id: string, body: { spec: ContainerSpec; pull?: PullPolicy }, host?: string) =>
  api.put<{ operation: Operation }>(`${API}/admin/containers/${enc(id)}${q(host)}`, body);

// --- registries (docker:admin; registries apply to every host, `host` is the host the login is checked on)
export const getRegistries = (api: ExtensionApi) => api.get<{ registries: Registry[] }>(`${API}/admin/registries`);
/** 201; the login is checked first (400 `login to <server> failed: ...`, 409 when the server exists). */
export const addRegistry = (api: ExtensionApi, body: { server: string; username: string; password: string }, host?: string) =>
  api.post<{ registry: Registry }>(`${API}/admin/registries${q(host)}`, body);
export const updateRegistry = (api: ExtensionApi, server: string, body: { username?: string; password?: string }, host?: string) =>
  api.put<{ registry: Registry }>(`${API}/admin/registries/${enc(server)}${q(host)}`, body);
export const removeRegistry = (api: ExtensionApi, server: string) => api.del<{ ok: true }>(`${API}/admin/registries/${enc(server)}`);
/** A refused login is `ok: false` with the engine's message, never an error. */
export const testRegistry = (api: ExtensionApi, server: string, host?: string) =>
  api.post<RegistryTest>(`${API}/admin/registries/${enc(server)}/test${q(host)}`);

// --- network attachments (docker:admin)
export const connectNetwork = (api: ExtensionApi, id: string, body: { container: string; aliases?: string[] }, host?: string) =>
  api.post<{ ok: true }>(`${API}/admin/networks/${enc(id)}/connect${q(host)}`, body);
export const disconnectNetwork = (api: ExtensionApi, id: string, body: { container: string; force?: boolean }, host?: string) =>
  api.post<{ ok: true }>(`${API}/admin/networks/${enc(id)}/disconnect${q(host)}`, body);
