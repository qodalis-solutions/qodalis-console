import type { ContainerSpec, MountType, PullPolicy } from './api';
import { splitCommand } from './format';

/**
 * The container form's model and its conversion to and from the contract's `ContainerSpec` (section 13 of
 * docs/superpowers/specs/2026-12-04-docker-plugin-design.md). The form keeps every value as the text a person typed
 * (sizes with units, durations with units, command lines); `formToSpec` turns it into a spec, `validateSpec` mirrors
 * the server's limits so the form can refuse early (the server checks again).
 */

/** What the server shows instead of a secret-like env value; sending `NAME=••••••` back keeps the container's value. */
export const MASK = '••••••';

const UNITS: Record<string, number> = { b: 1, k: 1024, m: 1024 ** 2, g: 1024 ** 3 };

/** `512m`, `1g`, `64k`, `100` (bytes), `-1`: the number of bytes, or null when the text is not a size. */
export function parseSize(text: string): number | null {
  const m = /^(-?\d+(?:\.\d+)?)\s*([bkmg])?b?$/i.exec(text.trim());
  if (!m) return null;
  const value = Number(m[1]) * UNITS[(m[2] ?? 'b').toLowerCase()];
  return Number.isInteger(value) ? value : null;
}

/** The shortest exact form of a byte count: `1g`, `512m`, `64k`, else plain bytes. */
export function formatSize(bytes: number): string {
  if (bytes <= 0) return String(bytes);
  for (const [unit, size] of [['g', UNITS.g], ['m', UNITS.m], ['k', UNITS.k]] as const) if (bytes % size === 0) return `${bytes / size}${unit}`;
  return String(bytes);
}

const DURATIONS: Record<string, number> = { ms: 0.001, s: 1, m: 60, h: 3600 };

/** `30s`, `1m`, `2h`, `500ms`, `30` (seconds): the number of seconds, or null when the text is not a duration. */
export function parseDuration(text: string): number | null {
  const m = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h)?$/i.exec(text.trim());
  if (!m) return null;
  return Math.round(Number(m[1]) * DURATIONS[(m[2] ?? 's').toLowerCase()] * 1000) / 1000;
}

/** The shortest exact form of a number of seconds: `1h`, `5m`, `30s`, else milliseconds. */
export function formatDuration(seconds: number): string {
  if (seconds > 0 && Number.isInteger(seconds)) {
    if (seconds % 3600 === 0) return `${seconds / 3600}h`;
    if (seconds % 60 === 0) return `${seconds / 60}m`;
    return `${seconds}s`;
  }
  return seconds > 0 ? `${Math.round(seconds * 1000)}ms` : String(seconds);
}

/** The words as one line `splitCommand` reads back: words with spaces, quotes or backslashes are quoted. */
export function joinCommand(words: string[]): string {
  return words.map(w => (w === '' ? "''" : /[\s"'\\]/.test(w) ? `"${w.replace(/(["\\])/g, '\\$1')}"` : w)).join(' ');
}

export interface EnvRow { name: string; value: string; masked: boolean; needsValue: boolean }
export interface PortRow { ip: string; public: string; private: string; type: 'tcp' | 'udp' | 'sctp' }
export interface MountRow { type: MountType; source: string; destination: string; readOnly: boolean; tmpfsSize: string }
export interface NetRow { name: string; aliases: string; ipv4: string; ipv6: string }
export interface UlimitRow { name: string; soft: string; hard: string }
export interface KeyRow { key: string; value: string }
export interface DeviceRow { host: string; container: string; permissions: string }

export interface ContainerForm {
  name: string;
  image: string;
  pull: PullPolicy;
  start: boolean;
  command: string;
  entrypoint: string;
  workdir: string;
  user: string;
  hostname: string;
  domainname: string;
  platform: string;
  env: EnvRow[];
  ports: PortRow[];
  publishAll: boolean;
  mounts: MountRow[];
  networkMode: string;
  networks: NetRow[];
  dns: string;
  dnsSearch: string;
  dnsOptions: string;
  extraHosts: string;
  restartPolicy: 'no' | 'always' | 'unless-stopped' | 'on-failure';
  maxRetries: string;
  memory: string;
  memoryReservation: string;
  memorySwap: string;
  cpus: string;
  cpuShares: string;
  cpusetCpus: string;
  pidsLimit: string;
  shmSize: string;
  ulimits: UlimitRow[];
  hcMode: 'inherit' | 'none' | 'custom';
  hcKind: 'CMD-SHELL' | 'CMD';
  hcTest: string;
  hcInterval: string;
  hcTimeout: string;
  hcStartPeriod: string;
  hcRetries: string;
  labels: KeyRow[];
  logDriver: string;
  logOptions: KeyRow[];
  sysctls: KeyRow[];
  init: boolean;
  readOnlyRootfs: boolean;
  autoRemove: boolean;
  stopSignal: string;
  stopTimeout: string;
  tty: boolean;
  openStdin: boolean;
  capAdd: string;
  capDrop: string;
  privileged: boolean;
  devices: DeviceRow[];
  securityOpt: string;
  pidMode: string;
  ipcMode: string;
  usernsMode: string;
  cgroupnsMode: string;
}

export const emptyForm = (): ContainerForm => ({
  name: '', image: '', pull: 'missing', start: true, command: '', entrypoint: '', workdir: '', user: '', hostname: '', domainname: '', platform: '',
  env: [], ports: [], publishAll: false, mounts: [], networkMode: '', networks: [], dns: '', dnsSearch: '', dnsOptions: '', extraHosts: '',
  restartPolicy: 'no', maxRetries: '', memory: '', memoryReservation: '', memorySwap: '', cpus: '', cpuShares: '', cpusetCpus: '', pidsLimit: '', shmSize: '', ulimits: [],
  hcMode: 'inherit', hcKind: 'CMD-SHELL', hcTest: '', hcInterval: '', hcTimeout: '', hcStartPeriod: '', hcRetries: '',
  labels: [], logDriver: '', logOptions: [], sysctls: [], init: false, readOnlyRootfs: false, autoRemove: false, stopSignal: '', stopTimeout: '', tty: false, openStdin: false,
  capAdd: '', capDrop: '', privileged: false, devices: [], securityOpt: '', pidMode: '', ipcMode: '', usernsMode: '', cgroupnsMode: '',
});

const ANONYMOUS_VOLUME = /^[0-9a-f]{64}$/;
const keyRows = (record: Record<string, string> | undefined): KeyRow[] => Object.entries(record ?? {}).map(([key, value]) => ({ key, value }));
const text = (list: string[] | undefined) => (list ?? []).join('\n');
const str = (value: number | undefined, format: (n: number) => string = String) => (value === undefined ? '' : format(value));

/**
 * A spec as form state. A duplicate drops the name, forgets the volume names of anonymous volumes (a copy must not
 * share the original's data) and asks for the env values the server hid.
 */
export function specToForm(spec: ContainerSpec, options: { duplicate?: boolean } = {}): ContainerForm {
  const f = emptyForm();
  const duplicate = options.duplicate === true;
  const hc = spec.healthcheck;
  return {
    ...f,
    name: duplicate ? '' : spec.name ?? '',
    image: spec.image,
    command: spec.command ? joinCommand(spec.command) : '',
    entrypoint: spec.entrypoint ? joinCommand(spec.entrypoint) : '',
    workdir: spec.workdir ?? '',
    user: spec.user ?? '',
    hostname: spec.hostname ?? '',
    domainname: spec.domainname ?? '',
    platform: spec.platform ?? '',
    env: (spec.env ?? []).map(entry => {
      const at = entry.indexOf('=');
      const name = at === -1 ? entry : entry.slice(0, at);
      const value = at === -1 ? '' : entry.slice(at + 1);
      const masked = value === MASK;
      return { name, value: masked ? '' : value, masked: masked && !duplicate, needsValue: masked && duplicate };
    }),
    ports: (spec.ports ?? []).map(p => ({ ip: p.ip ?? '', public: p.public === undefined || p.public === 0 ? '' : String(p.public), private: String(p.private), type: p.type ?? 'tcp' })),
    publishAll: spec.publishAll === true,
    mounts: (spec.mounts ?? []).map(m => ({
      type: m.type,
      source: duplicate && m.type === 'volume' && ANONYMOUS_VOLUME.test(m.source ?? '') ? '' : m.source ?? '',
      destination: m.destination,
      readOnly: m.readOnly === true,
      tmpfsSize: str(m.tmpfsSizeBytes, formatSize),
    })),
    networkMode: spec.networkMode ?? '',
    networks: (spec.networks ?? []).map(n => ({ name: n.name, aliases: (n.aliases ?? []).join(', '), ipv4: n.ipv4Address ?? '', ipv6: n.ipv6Address ?? '' })),
    dns: text(spec.dns),
    dnsSearch: text(spec.dnsSearch),
    dnsOptions: text(spec.dnsOptions),
    extraHosts: text(spec.extraHosts),
    restartPolicy: spec.restartPolicy ?? 'no',
    maxRetries: str(spec.maxRetries),
    memory: str(spec.memoryBytes, formatSize),
    memoryReservation: str(spec.memoryReservationBytes, formatSize),
    memorySwap: str(spec.memorySwapBytes, formatSize),
    cpus: str(spec.cpus),
    cpuShares: str(spec.cpuShares),
    cpusetCpus: spec.cpusetCpus ?? '',
    pidsLimit: str(spec.pidsLimit),
    shmSize: str(spec.shmSizeBytes, formatSize),
    ulimits: (spec.ulimits ?? []).map(u => ({ name: u.name, soft: String(u.soft), hard: String(u.hard) })),
    hcMode: !hc ? 'inherit' : hc.test[0] === 'NONE' ? 'none' : 'custom',
    hcKind: hc?.test[0] === 'CMD' ? 'CMD' : 'CMD-SHELL',
    hcTest: !hc || hc.test[0] === 'NONE' ? '' : hc.test[0] === 'CMD' ? joinCommand(hc.test.slice(1)) : hc.test[0] === 'CMD-SHELL' ? hc.test.slice(1).join(' ') : joinCommand(hc.test),
    hcInterval: str(hc?.intervalSeconds, formatDuration),
    hcTimeout: str(hc?.timeoutSeconds, formatDuration),
    hcStartPeriod: str(hc?.startPeriodSeconds, formatDuration),
    hcRetries: str(hc?.retries),
    labels: keyRows(spec.labels),
    logDriver: spec.logDriver ?? '',
    logOptions: keyRows(spec.logOptions),
    sysctls: keyRows(spec.sysctls),
    init: spec.init === true,
    readOnlyRootfs: spec.readOnlyRootfs === true,
    autoRemove: spec.autoRemove === true,
    stopSignal: spec.stopSignal ?? '',
    stopTimeout: str(spec.stopTimeoutSeconds),
    tty: spec.tty === true,
    openStdin: spec.openStdin === true,
    capAdd: (spec.capAdd ?? []).join(' '),
    capDrop: (spec.capDrop ?? []).join(' '),
    privileged: spec.privileged === true,
    devices: (spec.devices ?? []).map(d => ({ host: d.host, container: d.container ?? '', permissions: d.permissions ?? '' })),
    securityOpt: text(spec.securityOpt),
    pidMode: spec.pidMode ?? '',
    ipcMode: spec.ipcMode ?? '',
    usernsMode: spec.usernsMode ?? '',
    cgroupnsMode: spec.cgroupnsMode ?? '',
  };
}

/** A problem with a value: where (`ports.0.private`), what (a message code) and what the message names. */
export interface SpecIssue {
  path: string;
  code: IssueCode;
  params?: Record<string, string | number>;
}

export type IssueCode =
  | 'invalidNumber' | 'invalidSize' | 'invalidDuration' | 'invalidJson' | 'unknownField'
  | 'nameInvalid' | 'imageRequired' | 'imageInvalid' | 'workdirAbsolute'
  | 'envName' | 'envLimit' | 'envNeedsValue' | 'labelKey' | 'labelReserved' | 'labelLimit'
  | 'portPrivate' | 'portPublic' | 'portIp' | 'portLimit'
  | 'mountDestination' | 'mountBindSource' | 'mountBindNone' | 'mountBindOutside' | 'mountTmpfsSource' | 'mountLimit'
  | 'networkName' | 'networksWithMode' | 'extraHost' | 'retriesRange' | 'memoryMin' | 'swapMin' | 'cpusRange' | 'stopTimeoutRange'
  | 'ulimitName' | 'healthTest' | 'deviceHost' | 'needsPrivileged';

const lines = (value: string) => value.split('\n').map(l => l.trim()).filter(Boolean);
const words = (value: string) => value.split(/[\s,]+/).filter(Boolean);

/** The numeric fields that, once set on the container and then emptied, must be sent as "no limit" to take effect. */
const CLEARED: Partial<Record<keyof ContainerSpec, number | boolean | string>> = {
  maxRetries: 0, memoryBytes: 0, memoryReservationBytes: 0, memorySwapBytes: 0, cpus: 0, cpuShares: 0, cpusetCpus: '', pidsLimit: 0, shmSizeBytes: 0,
  tty: false, openStdin: false, init: false, readOnlyRootfs: false, autoRemove: false, privileged: false, publishAll: false,
};

/**
 * The form as a spec: only the fields that are set. Values that cannot be read (a size like `5x`) are reported and
 * left out. With the container's `original` spec (an edit), a limit or switch the form emptied is sent as "no limit"
 * / false. The server reads an edit's spec as the whole state (a missing field is the default too), so this only
 * makes the change visible in the request.
 */
export function formToSpec(form: ContainerForm, options: { original?: ContainerSpec; edit?: boolean } = {}): { spec: ContainerSpec; issues: SpecIssue[] } {
  const issues: SpecIssue[] = [];
  const spec: ContainerSpec = { image: form.image.trim() };
  const set = <K extends keyof ContainerSpec>(key: K, value: ContainerSpec[K] | undefined) => {
    if (value !== undefined) spec[key] = value;
  };
  const number = (path: string, value: string, integer = true): number | undefined => {
    const v = value.trim();
    if (!v) return undefined;
    const n = Number(v);
    if (!Number.isFinite(n) || (integer && !Number.isInteger(n))) {
      issues.push({ path, code: 'invalidNumber' });
      return undefined;
    }
    return n;
  };
  const size = (path: string, value: string): number | undefined => {
    if (!value.trim()) return undefined;
    const n = parseSize(value);
    if (n === null) issues.push({ path, code: 'invalidSize' });
    return n ?? undefined;
  };
  const duration = (path: string, value: string): number | undefined => {
    if (!value.trim()) return undefined;
    const n = parseDuration(value);
    if (n === null) issues.push({ path, code: 'invalidDuration' });
    return n ?? undefined;
  };
  const some = <T,>(list: T[]): T[] | undefined => (list.length ? list : undefined);
  const record = (rows: KeyRow[]) => {
    const out: Record<string, string> = {};
    for (const row of rows) if (row.key.trim()) out[row.key.trim()] = row.value;
    return Object.keys(out).length ? out : undefined;
  };

  if (form.name.trim()) spec.name = form.name.trim();
  const command = splitCommand(form.command);
  if (command.length) spec.command = command;
  // An entrypoint line of '' (two quotes) clears the image's: [""]
  if (form.entrypoint.trim()) spec.entrypoint = splitCommand(form.entrypoint);
  set('workdir', form.workdir.trim() || undefined);
  set('user', form.user.trim() || undefined);
  set('hostname', form.hostname.trim() || undefined);
  set('domainname', form.domainname.trim() || undefined);
  const env: string[] = [];
  // Row paths count the rows that are kept (blank rows are skipped), as validateSpec's do
  form.env.forEach(row => {
    const name = row.name.trim();
    if (!name && !row.value) return;
    if (row.needsValue && row.value === '') issues.push({ path: `env.${env.length}.value`, code: 'envNeedsValue', params: { name } });
    env.push(`${name}=${row.masked && row.value === '' ? MASK : row.value}`);
  });
  set('env', some(env));
  set('labels', record(form.labels));
  if (form.tty) spec.tty = true;
  if (form.openStdin) spec.openStdin = true;
  const ports: NonNullable<ContainerSpec['ports']> = [];
  form.ports.forEach(row => {
    if (!row.private.trim() && !row.public.trim() && !row.ip.trim()) return;
    const priv = number(`ports.${ports.length}.private`, row.private);
    const pub = number(`ports.${ports.length}.public`, row.public);
    ports.push({ private: priv ?? 0, ...(pub !== undefined ? { public: pub } : {}), ...(row.ip.trim() ? { ip: row.ip.trim() } : {}), ...(row.type !== 'tcp' ? { type: row.type } : {}) });
  });
  set('ports', some(ports));
  if (form.publishAll) spec.publishAll = true;
  const mounts: NonNullable<ContainerSpec['mounts']> = [];
  form.mounts.forEach(row => {
    if (!row.destination.trim() && !row.source.trim()) return;
    const tmpfs = row.type === 'tmpfs' ? size(`mounts.${mounts.length}.tmpfsSize`, row.tmpfsSize) : undefined;
    mounts.push({
      type: row.type,
      ...(row.type !== 'tmpfs' && row.source.trim() ? { source: row.source.trim() } : {}),
      destination: row.destination.trim(),
      ...(row.readOnly ? { readOnly: true } : {}),
      ...(tmpfs !== undefined ? { tmpfsSizeBytes: tmpfs } : {}),
    });
  });
  set('mounts', some(mounts));
  set('networkMode', form.networkMode.trim() || undefined);
  const networks = form.networks.filter(n => n.name.trim() || n.aliases.trim() || n.ipv4.trim() || n.ipv6.trim()).map(n => ({
    name: n.name.trim(),
    ...(words(n.aliases).length ? { aliases: words(n.aliases) } : {}),
    ...(n.ipv4.trim() ? { ipv4Address: n.ipv4.trim() } : {}),
    ...(n.ipv6.trim() ? { ipv6Address: n.ipv6.trim() } : {}),
  }));
  set('networks', some(networks));
  set('dns', some(lines(form.dns)));
  set('dnsSearch', some(lines(form.dnsSearch)));
  set('dnsOptions', some(lines(form.dnsOptions)));
  set('extraHosts', some(lines(form.extraHosts)));
  // Always explicit (a missing policy also means "no", as the server reads the spec as the whole state)
  spec.restartPolicy = form.restartPolicy;
  if (form.restartPolicy === 'on-failure') set('maxRetries', number('maxRetries', form.maxRetries));
  set('memoryBytes', size('memory', form.memory));
  set('memoryReservationBytes', size('memoryReservation', form.memoryReservation));
  set('memorySwapBytes', size('memorySwap', form.memorySwap));
  set('cpus', number('cpus', form.cpus, false));
  set('cpuShares', number('cpuShares', form.cpuShares));
  set('cpusetCpus', form.cpusetCpus.trim() || undefined);
  set('pidsLimit', number('pidsLimit', form.pidsLimit));
  set('shmSizeBytes', size('shmSize', form.shmSize));
  const ulimits = form.ulimits.filter(u => u.name.trim() || u.soft.trim() || u.hard.trim()).map((u, i) => {
    // `i` counts the kept rows: the filter ran first
    const soft = number(`ulimits.${i}.soft`, u.soft);
    const hard = number(`ulimits.${i}.hard`, u.hard);
    return { name: u.name.trim(), soft: soft ?? 0, hard: hard ?? soft ?? 0 };
  });
  set('ulimits', some(ulimits));
  if (form.hcMode === 'none') spec.healthcheck = { test: ['NONE'] };
  else if (form.hcMode === 'custom') {
    const test = form.hcKind === 'CMD' ? ['CMD', ...splitCommand(form.hcTest)] : ['CMD-SHELL', form.hcTest.trim()];
    const hc: NonNullable<ContainerSpec['healthcheck']> = { test };
    const interval = duration('healthcheck.interval', form.hcInterval);
    const timeout = duration('healthcheck.timeout', form.hcTimeout);
    const start = duration('healthcheck.startPeriod', form.hcStartPeriod);
    const retries = number('healthcheck.retries', form.hcRetries);
    if (interval !== undefined) hc.intervalSeconds = interval;
    if (timeout !== undefined) hc.timeoutSeconds = timeout;
    if (start !== undefined) hc.startPeriodSeconds = start;
    if (retries !== undefined) hc.retries = retries;
    spec.healthcheck = hc;
  }
  set('stopSignal', form.stopSignal.trim() || undefined);
  set('stopTimeoutSeconds', number('stopTimeout', form.stopTimeout));
  if (form.init) spec.init = true;
  if (form.readOnlyRootfs) spec.readOnlyRootfs = true;
  if (form.autoRemove) spec.autoRemove = true;
  set('logDriver', form.logDriver.trim() || undefined);
  set('logOptions', record(form.logOptions));
  set('sysctls', record(form.sysctls));
  set('capAdd', some(words(form.capAdd)));
  set('capDrop', some(words(form.capDrop)));
  if (form.privileged) spec.privileged = true;
  const devices = form.devices.filter(d => d.host.trim() || d.container.trim()).map(d => ({
    host: d.host.trim(),
    ...(d.container.trim() ? { container: d.container.trim() } : {}),
    ...(d.permissions.trim() ? { permissions: d.permissions.trim() } : {}),
  }));
  set('devices', some(devices));
  set('securityOpt', some(lines(form.securityOpt)));
  set('pidMode', form.pidMode.trim() || undefined);
  set('ipcMode', form.ipcMode.trim() || undefined);
  set('usernsMode', form.usernsMode.trim() || undefined);
  set('cgroupnsMode', form.cgroupnsMode.trim() || undefined);
  // An edit keeps the container's platform; a create may pick one
  if (!options.edit) set('platform', form.platform.trim() || undefined);

  const original = options.original;
  if (original) {
    for (const [key, neutral] of Object.entries(CLEARED)) {
      const k = key as keyof ContainerSpec;
      if (original[k] !== undefined && original[k] !== neutral && spec[k] === undefined) (spec as unknown as Record<string, unknown>)[k] = neutral;
    }
  }
  return { spec, issues };
}

/** The fields a spec may carry; any other is refused by the server (`unknown field <name>`). */
export const SPEC_FIELDS: ReadonlySet<string> = new Set([
  'name', 'image', 'command', 'entrypoint', 'workdir', 'user', 'hostname', 'domainname', 'env', 'labels', 'tty', 'openStdin', 'ports', 'publishAll',
  'mounts', 'networkMode', 'networks', 'dns', 'dnsSearch', 'dnsOptions', 'extraHosts', 'restartPolicy', 'maxRetries', 'memoryBytes',
  'memoryReservationBytes', 'memorySwapBytes', 'cpus', 'cpuShares', 'cpusetCpus', 'pidsLimit', 'shmSizeBytes', 'ulimits', 'healthcheck', 'stopSignal',
  'stopTimeoutSeconds', 'init', 'readOnlyRootfs', 'autoRemove', 'logDriver', 'logOptions', 'sysctls', 'capAdd', 'capDrop', 'privileged', 'devices',
  'securityOpt', 'pidMode', 'ipcMode', 'usernsMode', 'cgroupnsMode', 'platform',
]);

const NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const MIN_MEMORY = 6291456;

const isIp = (value: string) => /^(\d{1,3})(\.\d{1,3}){3}$/.test(value) ? value.split('.').every(n => Number(n) <= 255) : /^[0-9a-fA-F:.]+$/.test(value) && value.includes(':');
const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);

/** A path without `.`, `..`, repeated and trailing slashes; null when a `..` is left (it leads outside the root). */
export function normalizePath(path: string): string | null {
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (!out.length) return null;
      out.pop();
    } else out.push(part);
  }
  return `/${out.join('/')}`;
}

/** Whether a bind source is one of the allowed folders or lies under one (compared as text after normalizing). */
export function bindAllowed(source: string, folders: string[]): boolean {
  const s = normalizePath(source);
  if (s === null) return false;
  return folders.some(folder => {
    const f = normalizePath(folder);
    return f !== null && (f === '/' || s === f || s.startsWith(`${f}/`));
  });
}

export interface SpecContext {
  /** `allowPrivileged` of the settings; the host-power fields need it unless the container already has them. */
  allowPrivileged: boolean;
  /** `bindMounts` of the settings; undefined (an older server): the server decides. */
  bindMounts?: string[];
  /** The container's spec before the edit: what it already has is not checked again. */
  original?: ContainerSpec;
}

/** Fields that give a container power over the host, with the value that counts as set. */
const POWER: Array<{ field: keyof ContainerSpec; host?: boolean }> = [
  { field: 'privileged' }, { field: 'capAdd' }, { field: 'devices' }, { field: 'securityOpt' },
  { field: 'networkMode', host: true }, { field: 'pidMode', host: true }, { field: 'ipcMode', host: true }, { field: 'usernsMode', host: true }, { field: 'cgroupnsMode', host: true },
];

/** The limits of the contract (section 13) checked on a spec, as the server checks them (400 before any operation). */
export function validateSpec(raw: ContainerSpec, context: SpecContext): SpecIssue[] {
  const issues: SpecIssue[] = [];
  const add = (path: string, code: IssueCode, params?: SpecIssue['params']) => void issues.push({ path, code, params });
  const spec = raw as ContainerSpec & Record<string, unknown>;
  for (const key of Object.keys(spec)) if (!SPEC_FIELDS.has(key)) add(key, 'unknownField', { name: key });
  if (spec.name !== undefined && !NAME.test(spec.name)) add('name', 'nameInvalid');
  const image = typeof spec.image === 'string' ? spec.image : '';
  if (!image.trim()) add('image', 'imageRequired');
  else if (image.length > 255 || /\s/.test(image)) add('image', 'imageInvalid');
  if (spec.workdir !== undefined && !spec.workdir.startsWith('/')) add('workdir', 'workdirAbsolute');

  const env = spec.env ?? [];
  if (env.length > 200) add('env', 'envLimit');
  env.forEach((entry, i) => {
    const name = entry.split('=')[0];
    if (!ENV_NAME.test(name)) add(`env.${i}.name`, 'envName', { name });
  });
  const labels = Object.keys(spec.labels ?? {});
  if (labels.length > 100) add('labels', 'labelLimit');
  labels.forEach((key, i) => {
    if (!key) add(`labels.${i}.key`, 'labelKey');
    else if (key.startsWith('com.docker.compose.')) add(`labels.${i}.key`, 'labelReserved');
  });

  const ports = spec.ports ?? [];
  if (ports.length > 100) add('ports', 'portLimit');
  ports.forEach((p, i) => {
    if (!isInt(p.private) || p.private < 1 || p.private > 65535) add(`ports.${i}.private`, 'portPrivate');
    if (p.public !== undefined && (!isInt(p.public) || p.public < 0 || p.public > 65535)) add(`ports.${i}.public`, 'portPublic');
    if (p.ip !== undefined && !isIp(p.ip)) add(`ports.${i}.ip`, 'portIp');
  });

  const mounts = spec.mounts ?? [];
  if (mounts.length > 50) add('mounts', 'mountLimit');
  const keptBinds = new Set((context.original?.mounts ?? []).filter(m => m.type === 'bind').map(m => m.source));
  mounts.forEach((m, i) => {
    if (!m.destination || !m.destination.startsWith('/')) add(`mounts.${i}.destination`, 'mountDestination');
    if (m.type === 'tmpfs' && m.source) add(`mounts.${i}.source`, 'mountTmpfsSource');
    if (m.type === 'bind') {
      if (!m.source || !m.source.startsWith('/')) add(`mounts.${i}.source`, 'mountBindSource');
      else if (context.bindMounts && !keptBinds.has(m.source)) {
        if (context.bindMounts.length === 0) add(`mounts.${i}.source`, 'mountBindNone');
        else if (!bindAllowed(m.source, context.bindMounts)) add(`mounts.${i}.source`, 'mountBindOutside', { source: m.source });
      }
    }
    if (m.tmpfsSizeBytes !== undefined && (!isInt(m.tmpfsSizeBytes) || m.tmpfsSizeBytes < 0)) add(`mounts.${i}.tmpfsSize`, 'invalidSize');
  });

  const mode = spec.networkMode;
  const networks = spec.networks ?? [];
  if (networks.length && mode && (mode === 'host' || mode === 'none' || mode.startsWith('container:'))) add('networks', 'networksWithMode', { mode });
  networks.forEach((n, i) => {
    if (!n.name) add(`networks.${i}.name`, 'networkName');
  });
  (spec.extraHosts ?? []).forEach((h, i) => {
    if (!/^[^:\s]+:\S+$/.test(h)) add(`extraHosts.${i}`, 'extraHost');
  });

  if (spec.maxRetries !== undefined && (!isInt(spec.maxRetries) || spec.maxRetries < 0 || spec.maxRetries > 100)) add('maxRetries', 'retriesRange');
  if (spec.memoryBytes !== undefined && spec.memoryBytes !== 0 && (!isInt(spec.memoryBytes) || spec.memoryBytes < MIN_MEMORY)) add('memory', 'memoryMin');
  if (spec.memorySwapBytes !== undefined && (!isInt(spec.memorySwapBytes) || spec.memorySwapBytes < -1)) add('memorySwap', 'swapMin');
  if (spec.cpus !== undefined && spec.cpus !== 0 && !(spec.cpus >= 0.01 && spec.cpus <= 1024)) add('cpus', 'cpusRange');
  if (spec.stopTimeoutSeconds !== undefined && (!isInt(spec.stopTimeoutSeconds) || spec.stopTimeoutSeconds < 0 || spec.stopTimeoutSeconds > 3600)) add('stopTimeout', 'stopTimeoutRange');
  (spec.ulimits ?? []).forEach((u, i) => {
    if (!u.name) add(`ulimits.${i}.name`, 'ulimitName');
  });
  const hc = spec.healthcheck;
  if (hc && hc.test[0] !== 'NONE' && (hc.test.length < 2 || hc.test.slice(1).every(w => !w.trim()))) add('healthcheck.test', 'healthTest');
  (spec.devices ?? []).forEach((d, i) => {
    if (!d.host) add(`devices.${i}.host`, 'deviceHost');
  });

  if (!context.allowPrivileged) {
    const before = (context.original ?? {}) as Record<string, unknown>;
    for (const { field, host } of POWER) {
      const now = spec[field];
      const had = before[field];
      const widened = Array.isArray(now)
        ? now.some(item => !(Array.isArray(had) && had.some(h => JSON.stringify(h) === JSON.stringify(item))))
        : host ? now === 'host' && had !== 'host' : now === true && had !== true;
      if (widened) add(field, 'needsPrivileged', { field });
    }
  }
  return issues;
}
