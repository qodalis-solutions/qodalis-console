import { vi } from 'vitest';

/** A WebSocket stand-in that records every socket the app opens. */
export class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readonly url: string;
  readyState = FakeWebSocket.CONNECTING;
  onopen: ((e: Event) => void) | null = null;
  onclose: ((e: CloseEvent) => void) | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  /** Server accepted the connection. */
  open(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.(new Event('open'));
  }

  /** Every frame the client sent, parsed. */
  sent: Record<string, unknown>[] = [];

  /** The subscriptions the client holds on this socket (protocol v2): id → patterns. */
  get subscriptions(): Map<string, string[]> {
    const subs = new Map<string, string[]>();
    for (const frame of this.sent) {
      if (frame.op === 'subscribe') subs.set(String(frame.id), frame.patterns as string[]);
      else if (frame.op === 'unsubscribe') subs.delete(String(frame.id));
    }
    return subs;
  }

  get isV2(): boolean {
    return this.url.includes('/ws/v2/');
  }

  /**
   * The server sent something. A frame with an `op` goes out as it is. Anything else is a server event as the tests have
   * always written it (`{ type, ...fields, timestamp? }`): on a v2 socket it becomes an `event` frame (the fields in
   * `data`, a `timestamp` also there) for the subscriptions whose patterns match, on a v1 socket the flat message.
   */
  emit(data: unknown): void {
    const frame = data as Record<string, unknown>;
    if (!this.isV2 || typeof frame?.op === 'string') {
      this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(data) }));
      return;
    }
    const { type, timestamp, ...rest } = frame;
    const subs = [...this.subscriptions].filter(([, patterns]) => patterns.some(p => p === '*' || (p.endsWith('*') ? String(type).startsWith(p.slice(0, -1)) : p === type))).map(([id]) => id);
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ op: 'event', subs, event: { id: `evt-${Math.random().toString(36).slice(2)}`, type, time: timestamp ?? new Date().toISOString(), source: 'test', data: timestamp === undefined ? rest : { ...rest, timestamp } } }) }));
  }

  /** Server (or network) closed the connection, with `code` (1012: the server restarts). */
  drop(code?: number): void {
    if (this.readyState === FakeWebSocket.CLOSED) return;
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.(new CloseEvent('close', code === undefined ? {} : { code }));
  }

  send(frame?: string): void {
    if (frame) this.sent.push(JSON.parse(frame));
  }

  close(): void {
    this.drop();
  }

  static get live(): FakeWebSocket[] {
    return FakeWebSocket.instances.filter(ws => ws.readyState !== FakeWebSocket.CLOSED);
  }

  static install(): void {
    FakeWebSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeWebSocket);
  }
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export interface FakeServer {
  mode: Response | 'network-error' | (() => Response);
  /** Requests are signed in when they carry this token (or when `hostSession` is true). */
  validToken: string | null;
  /** External mode with a host cookie session: signed in without a bearer token. */
  hostSession: boolean;
  enabledFeatures: string[] | undefined;
  shell: boolean;
  plugins: unknown[];
  /** `GET /plugins/installed`; undefined answers like an older server ("Plugin not found"). */
  installedPlugins: unknown[] | undefined;
  audit: unknown[];
  /** Extra answers by path (without the query), e.g. `/api/v1/qcli/jobs`: a body, or a Response (an error status). */
  routes: Record<string, unknown>;
  /** Paths that answer 401 regardless of the token. */
  unauthorized: Set<string>;
  login: () => Response;
  requests: string[];
}

/** A fetch stub answering the Console's API calls. */
export function installFakeServer(overrides: Partial<FakeServer> = {}): FakeServer {
  const server: FakeServer = {
    mode: json({ mode: 'password', signInUrl: null }),
    validToken: 'good-token',
    hostSession: false,
    enabledFeatures: [],
    shell: false,
    plugins: [],
    installedPlugins: [],
    audit: [],
    routes: {},
    unauthorized: new Set(),
    login: () => json({ error: 'Invalid credentials' }, 401),
    requests: [],
    ...overrides,
  };

  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = String(input).split('?')[0];
    server.requests.push(path);
    const auth = (init.headers as Record<string, string> | undefined)?.Authorization;
    const signedIn = server.hostSession || (!!server.validToken && auth === `Bearer ${server.validToken}`);

    if (path === '/api/v1/qcli/auth/mode') {
      if (server.mode === 'network-error') throw new TypeError('Failed to fetch');
      return typeof server.mode === 'function' ? server.mode() : server.mode.clone();
    }
    if (path === '/api/v1/qcli/auth/login') return server.login();
    if (path === '/api/v1/qcli/capabilities') {
      return json({ os: 'linux', shell: server.shell, platform: 'dotnet', version: '1.0.0', features: [], sockets: { events: [1, 2] } });
    }
    if (path === '/api/v1/qcli/sessions/ws-ticket') return new Response('', { status: 404 });
    if (!signedIn || server.unauthorized.has(path)) return json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
    if (path in server.routes) {
      const answer = server.routes[path];
      return answer instanceof Response ? answer.clone() : json(answer);
    }

    switch (path) {
      case '/api/v1/qcli/auth/me':
        return json({ username: 'alice', authenticatedAt: new Date(0).toISOString() });
      case '/api/v1/qcli/status':
        return json({
          uptimeSeconds: 10, startedAt: new Date(0).toISOString(), memoryUsageMb: 1, cpuUsagePercent: null,
          platform: 'dotnet', platformVersion: '10', activeWsConnections: 1, activeShellSessions: 0,
          registeredCommands: 2, registeredJobs: 0, os: 'linux',
          ...(server.enabledFeatures ? { enabledFeatures: server.enabledFeatures } : {}),
        });
      case '/api/v1/qcli/plugins':
        return json(server.plugins);
      case '/api/v1/qcli/plugins/installed':
        return server.installedPlugins
          ? json(server.installedPlugins)
          : json({ error: 'Plugin not found', code: 'PLUGIN_NOT_FOUND' }, 404);
      case '/api/v1/qcli/audit':
        return json(server.audit);
      case '/api/v1/qcli/config':
        return json({ sections: [] });
      // A server without the cache API unless a test gives it one
      case '/api/v1/qcli/cache/stats':
        return json({ error: 'not found' }, 404);
      case '/api/v1/qcli/logs':
        return json({ entries: [], total: 0, limit: 100, offset: 0 });
      default:
        return json([]);
    }
  }));
  return server;
}

/** A `matchMedia` for a screen `width` pixels wide: min-width / max-width queries match by it, others never do. */
export function stubScreenWidth(width: number): void {
  vi.stubGlobal('matchMedia', (query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    const max = /max-width:\s*(\d+)px/.exec(query);
    const matches = (min || max) ? (!min || width >= Number(min[1])) && (!max || width <= Number(max[1])) : false;
    return { matches, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false };
  });
}
