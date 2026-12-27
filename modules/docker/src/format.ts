import type { Container, ContainerState, Health, PortMapping, StackState } from './api';

export const NONE = '—';

/** The Console's Config page for the Docker plugin's settings (outside the module's own pages). */
export function configHref(here = typeof window === 'undefined' ? '' : window.location.pathname): string {
  const at = here.indexOf('/x/');
  const base = at === -1 ? '' : here.slice(0, at);
  return `${base}/system/config?${new URLSearchParams({ provider: 'docker' })}`;
}

/** The server's refusal on a server without sign-in (contract section 6). */
export const needsProtectedServer = (error: string | null | undefined) => !!error && /needs a protected server/i.test(error);

type Variant = 'success' | 'warning' | 'error' | 'info' | 'neutral';

export function stateVariant(state: ContainerState | string): Variant {
  switch (state) {
    case 'running':
      return 'success';
    case 'paused':
    case 'restarting':
      return 'warning';
    case 'dead':
      return 'error';
    case 'exited':
    case 'created':
    case 'removing':
    default:
      return 'neutral';
  }
}

export function healthVariant(health: Health): Variant {
  return health === 'healthy' ? 'success' : health === 'unhealthy' ? 'error' : health === 'starting' ? 'warning' : 'neutral';
}

/** A stack name the compose routes accept (the server checks the same rule). */
export const STACK_NAME = /^[a-z0-9][a-z0-9_-]{0,62}$/;

export function stackVariant(state: StackState): Variant {
  return state === 'running' ? 'success' : state === 'partial' ? 'warning' : 'neutral';
}

/** `0.0.0.0:8080→80/tcp`, or `80/tcp` when not published. */
export function portText(port: PortMapping): string {
  const inner = `${port.private}/${port.type}`;
  if (port.public === undefined || port.public === null) return inner;
  return `${port.ip ? `${port.ip}:` : ''}${port.public}→${inner}`;
}

/** The ports as shown in a table cell: published ones once per public port (IPv4 and IPv6 bindings fold together). */
export function portsText(ports: PortMapping[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const port of ports) {
    const key = `${port.public ?? ''}:${port.private}/${port.type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(portText(port));
  }
  return out.join(', ');
}

/** Actions that make sense for a container's state (the engine answers the others with a conflict). */
export function containerActions(c: Pick<Container, 'state'>) {
  const live = c.state === 'running' || c.state === 'restarting' || c.state === 'paused';
  return {
    start: !live,
    stop: live,
    restart: c.state === 'running' || c.state === 'paused',
    pause: c.state === 'running',
    unpause: c.state === 'paused',
    kill: live,
  };
}

/** Splits a command line into arguments: spaces separate, single and double quotes group, a backslash escapes. */
export function splitCommand(text: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let started = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '\\' && quote === '"' && i + 1 < text.length) current += text[++i];
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      started = true;
    } else if (ch === '\\' && i + 1 < text.length) {
      current += text[++i];
      started = true;
    } else if (/\s/.test(ch)) {
      if (started || current) args.push(current);
      current = '';
      started = false;
    } else {
      current += ch;
      started = true;
    }
  }
  if (started || current) args.push(current);
  return args;
}

/** 0-100 of an operation's progress, or null when it has none. */
export function progressPercent(progress: { current: number; total: number } | null): number | null {
  if (!progress || !(progress.total > 0)) return null;
  return Math.max(0, Math.min(100, Math.round((progress.current / progress.total) * 100)));
}

/** The first image tag, else the short id. */
export const imageName = (tags: string[], shortId: string) => tags[0] ?? shortId;

/** Containers whose name, image, stack, service or id match every word of `query`. */
export function filterContainers(containers: Container[], query: string, showStopped: boolean): Container[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return containers.filter(c => {
    if (!showStopped && c.state !== 'running' && c.state !== 'restarting' && c.state !== 'paused') return false;
    const hay = `${c.name} ${c.image} ${c.stack ?? ''} ${c.service ?? ''} ${c.shortId}`.toLowerCase();
    return words.every(w => hay.includes(w));
  });
}

const ESC = String.fromCharCode(27);
const ANSI = new RegExp(`${ESC}\\[[0-9;?]*[ -/]*[@-~]`, 'g');
/** Log text without terminal colour codes (the page shows plain text). */
export const stripAnsi = (text: string) => text.replace(ANSI, '');
