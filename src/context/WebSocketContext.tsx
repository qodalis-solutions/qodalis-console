import { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback, type ReactNode } from 'react';
import { ApiError, buildWebSocketUrl } from '../api/client';
import { getCapabilities } from '../api/status';

type WsStatus = 'connected' | 'connecting' | 'disconnected' | 'reconnecting';
type CloseHandler = (code: number) => void;

/** An event as protocol v2 delivers it (events transport contract, section 3A.4). */
export interface EventEnvelope {
  id: string;
  type: string;
  time: string;
  source: string;
  correlationId?: string;
  causationId?: string;
  data: Record<string, unknown>;
}
type EventHandler = (event: EventEnvelope) => void;

export interface WsState {
  status: WsStatus;
  /**
   * Calls `handler` with the envelope of every event matching one of `patterns` (`job:*`, `flow:run-failed`; `*` is
   * for the Live tab on request). One socket serves every subscriber: identical patterns share one server
   * subscription, and all are sent again after a reconnect. Returns the unsubscribe.
   */
  subscribe: (patterns: string | readonly string[], handler: EventHandler) => () => void;
  /** Called with the close code whenever the server (or the network) closes the socket (1012: service restart). */
  onClose: (handler: CloseHandler) => () => void;
  /** Connects again now, with the backoff started over (the server is back after a restart). */
  reconnect: () => void;
  /** The protocol in use: 2, or 1 against an older server (null before the first connection). */
  protocol: 1 | 2 | null;
  /** Events the server dropped for this socket because the browser was slow (sum of its `lagged` frames). */
  lagged: number;
}

export const EVENTS_V2_PATH = '/ws/v2/qcli/events';
export const EVENTS_V1_PATH = '/ws/v1/qcli/events';
/** How often the client pings the server (protocol v2). */
export const PING_MS = 30000;

/** The most patterns the Console puts in one subscription (the server accepts 16). */
const MAX_PATTERNS_PER_SUBSCRIPTION = 16;

/**
 * The pattern the server understands for `pattern`: an event type, `namespace:*` or `*`. A wildcard inside a name
 * (`flow:run-*`) is asked as its namespace (`flow:*`) and matched here, so handlers still get only what they asked for.
 */
export function serverPattern(pattern: string): string {
  if (pattern === '*' || !pattern.endsWith('*') || pattern.endsWith(':*')) return pattern;
  const colon = pattern.lastIndexOf(':');
  return colon < 0 ? '*' : `${pattern.slice(0, colon)}:*`;
}

/** Does `pattern` (`*`, `job:*`, `flow:run-failed`) match event type `type`? The bus's own rule: a trailing `*` is a prefix. */
export function matchesPattern(pattern: string, type: string): boolean {
  if (pattern === '*') return true;
  if (pattern.endsWith('*')) return type.startsWith(pattern.slice(0, -1));
  return pattern === type;
}

/**
 * The server's rule for a subscriber's pattern, as the Map and the Catalog draw it: `*` is everything, only `ns:*` is a prefix
 * (a subscriber named `job*` does not react to `jobs:x`), anything else is an exact name.
 */
export function matchesServerPattern(pattern: string, type: string): boolean {
  if (pattern === '*') return true;
  if (pattern.endsWith(':*')) return type.startsWith(pattern.slice(0, -1));
  return pattern === type;
}

/** The v1 shape of an event (`{ ...data, type, timestamp }`, plus `data` and the envelope's fields), for code written for it. */
export function flattenEvent(event: EventEnvelope): Record<string, unknown> {
  return { ...event.data, id: event.id, type: event.type, timestamp: event.time, time: event.time, source: event.source, correlationId: event.correlationId, causationId: event.causationId, data: event.data };
}

/**
 * {@link WsState.subscribe} for code that takes the kit's `(pattern, listener(flat event))` shape (the extension host's
 * `onServerEvent`, which published modules use): the listener gets {@link flattenEvent} of the envelope. Kept so the
 * kit's public signature does not change; the Console's own code reads envelopes.
 */
export function flatSubscribe(subscribe: WsState['subscribe']): (pattern: string, listener: (event: Record<string, unknown>) => void) => () => void {
  return (pattern, listener) => subscribe(pattern, event => listener(flattenEvent(event)));
}

/** A v1 message (`{ ...data, type, timestamp }`) as an envelope. */
function fromV1(message: Record<string, unknown>): EventEnvelope {
  const { type, timestamp, id, source, correlationId, causationId, ...data } = message;
  return {
    id: typeof id === 'string' ? id : '',
    type: String(type ?? ''),
    time: typeof timestamp === 'string' ? timestamp : new Date().toISOString(),
    source: typeof source === 'string' ? source : '',
    ...(typeof correlationId === 'string' ? { correlationId } : {}),
    ...(typeof causationId === 'string' ? { causationId } : {}),
    data: (data.data && typeof data.data === 'object' && Object.keys(data).length === 1 ? data.data : data) as Record<string, unknown>,
  };
}

/** First reconnect delay; doubles per failed attempt. */
export const RECONNECT_BASE_MS = 1000;
/** Longest reconnect delay. */
export const RECONNECT_MAX_MS = 30000;
/**
 * A connection must stay open this long before the backoff starts over. Resetting on `open`
 * alone turns a server that accepts and then drops the socket into a reconnect every second.
 */
export const STABLE_CONNECTION_MS = 10000;

/** Delay before reconnect attempt `attempt` (0-based): 1s, 2s, 4s … capped at 30s. */
export function reconnectDelay(attempt: number): number {
  return Math.min(RECONNECT_BASE_MS * 2 ** Math.min(attempt, 30), RECONNECT_MAX_MS);
}

const WsContext = createContext<WsState | null>(null);

/**
 * The app's single events WebSocket. Mount it once, above the routes: it connects while
 * `enabled` (signed in) and is never re-created by route changes or re-renders; subscribers
 * come and go through {@link WsState.subscribe} without touching the socket. It speaks protocol v2
 * (`/ws/v2/qcli/events`: the client subscribes, the server filters by subscription and audience) and falls back to v1
 * (every event, matched here) on a server that refuses the v2 upgrade.
 */
export function WebSocketProvider({ enabled = true, children }: { enabled?: boolean; children: ReactNode }) {
  const [status, setStatus] = useState<WsStatus>('connecting');
  const [protocol, setProtocol] = useState<1 | 2 | null>(null);
  const [lagged, setLagged] = useState(0);
  const entriesRef = useRef(new Map<number, { patterns: string[]; handler: EventHandler }>());
  const entryCount = useRef(0);
  // One server subscription per distinct pattern: its id and how many entries use it
  const patternsRef = useRef(new Map<string, { id: string | null; refs: number }>());
  // The server subscriptions: id -> the server patterns it carries
  const subsRef = useRef(new Map<string, Set<string>>());
  const subCount = useRef(0);
  const pendingRef = useRef<string[]>([]);
  const flushScheduled = useRef(false);
  const sendRef = useRef<(frame: Record<string, unknown>) => void>(() => {});
  const closeHandlersRef = useRef(new Set<CloseHandler>());
  const reconnectRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!enabled) return;

    // Per-connection-lifetime state: a ticket request still in flight when this effect is
    // cleaned up (sign-out, StrictMode re-run) must not open a second socket afterwards.
    let disposed = false;
    let ws: WebSocket | null = null;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let stableTimer: ReturnType<typeof setTimeout> | undefined;
    let pingTimer: ReturnType<typeof setInterval> | undefined;
    // The protocol the server offers (`capabilities.sockets.events`): v2 when it lists 2, else v1 directly
    let version: 1 | 2 = 1;

    const scheduleReconnect = (delay = reconnectDelay(attempt)) => {
      if (disposed) return;
      setStatus('reconnecting');
      attempt++;
      retryTimer = setTimeout(() => void connect(), delay);
    };

    const deliver = (event: EventEnvelope, ids: readonly string[] | null) => {
      for (const entry of [...entriesRef.current.values()]) {
        const wanted = ids
          ? entry.patterns.some(p => { const id = patternsRef.current.get(serverPattern(p))?.id; return !!id && ids.includes(id) && matchesPattern(p, event.type); })
          : entry.patterns.some(p => matchesPattern(p, event.type));
        if (!wanted) continue;
        try {
          entry.handler(event);
        } catch (err) {
          console.error('Event handler failed', err);
        }
      }
    };

    const dispatch = (raw: unknown) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(String(raw));
      } catch {
        return; // ignore non-JSON
      }
      if (version === 1) {
        deliver(fromV1(data), null);
        return;
      }
      switch (data.op) {
        case 'event':
          if (data.event && typeof data.event === 'object') deliver(data.event as EventEnvelope, Array.isArray(data.subs) ? (data.subs as string[]) : []);
          break;
        case 'lagged':
          if (typeof data.dropped === 'number') setLagged(n => n + (data.dropped as number));
          break;
        case 'ping':
          sendRef.current({ op: 'pong' });
          break;
        default:
          break; // hello, subscribed, unsubscribed, pong, error: nothing to do
      }
    };

    // A ticket request in flight: reconnect() must not start a second one
    let connecting = false;
    const opened = (socket: WebSocket, mine: 1 | 2) => {
      setStatus('connected');
      setProtocol(mine);
      // v1 has no frames: the server sends everything and the patterns are matched here
      if (mine === 2) {
        sendRef.current = frame => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(frame)); };
        // Every subscription is sent again on a new connection
        for (const [id, set] of subsRef.current) if (set.size > 0) sendRef.current({ op: 'subscribe', id, patterns: [...set] });
        clearInterval(pingTimer);
        pingTimer = setInterval(() => sendRef.current({ op: 'ping' }), PING_MS);
      }
      clearTimeout(stableTimer);
      stableTimer = setTimeout(() => {
        attempt = 0;
      }, STABLE_CONNECTION_MS);
    };

    const closed = (socket: WebSocket, e: CloseEvent) => {
      clearTimeout(stableTimer);
      clearInterval(pingTimer);
      if (ws === socket) ws = null;
      sendRef.current = () => {};
      closeHandlersRef.current.forEach(fn => fn(typeof e?.code === 'number' ? e.code : 1006));
      scheduleReconnect();
    };

    const connect = async () => {
      connecting = true;
      // Which protocol to speak: read at every attempt, so a server that was updated is found
      try {
        const caps = await getCapabilities();
        const events = (caps?.sockets as { events?: unknown } | undefined)?.events;
        version = Array.isArray(events) && events.includes(2) ? 2 : 1;
      } catch (err) {
        // A server without the route is an older one (v1); any other failure is a server that cannot be reached now
        if (err instanceof ApiError && (err.status === 404 || err.status === 405)) version = 1;
        else {
          connecting = false;
          if (!disposed) scheduleReconnect();
          return;
        }
      }
      // A fresh single-use ticket per attempt (see buildWebSocketUrl)
      let url: string | null;
      try {
        url = await buildWebSocketUrl(version === 2 ? EVENTS_V2_PATH : EVENTS_V1_PATH);
      } catch {
        connecting = false;
        // No ticket now (server down or failing): try again later, never with the token in the URL
        if (!disposed) scheduleReconnect();
        return;
      }
      connecting = false;
      if (disposed) return;
      if (!url) {
        // Signed out or the session ended: the next API call sends the user to sign-in.
        setStatus('disconnected');
        return;
      }

      const socket = new WebSocket(url);
      ws = socket;
      const mine = version;
      socket.onopen = () => opened(socket, mine);
      socket.onmessage = e => dispatch(e.data);
      // A v2 socket that fails after the capabilities promised it is the server being down: the same retry as for v1
      socket.onclose = (e: CloseEvent) => closed(socket, e);
      socket.onerror = () => socket.close();
    };

    reconnectRef.current = () => {
      if (disposed || connecting) return;
      clearTimeout(retryTimer);
      attempt = 0;
      if (ws) {
        // Already open (it reconnected on its own): keep it
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) return;
        ws.onclose = null;
        ws = null;
      }
      void connect();
    };

    void connect();
    return () => {
      disposed = true;
      reconnectRef.current = () => {};
      sendRef.current = () => {};
      clearTimeout(retryTimer);
      clearTimeout(stableTimer);
      clearInterval(pingTimer);
      if (ws) {
        ws.onclose = null;
        ws.close();
        ws = null;
      }
    };
  }, [enabled]);

  // The patterns added in one tick go out as few subscriptions as possible (the server limits both)
  const flushPending = useCallback(() => {
    flushScheduled.current = false;
    const wanted = [...new Set(pendingRef.current)].filter(pattern => patternsRef.current.get(pattern)?.id === null);
    pendingRef.current = [];
    for (let i = 0; i < wanted.length; i += MAX_PATTERNS_PER_SUBSCRIPTION) {
      const chunk = wanted.slice(i, i + MAX_PATTERNS_PER_SUBSCRIPTION);
      const id = `s${++subCount.current}`;
      subsRef.current.set(id, new Set(chunk));
      for (const pattern of chunk) patternsRef.current.get(pattern)!.id = id;
      sendRef.current({ op: 'subscribe', id, patterns: chunk });
    }
  }, []);

  const subscribe = useCallback((patterns: string | readonly string[], handler: EventHandler) => {
    const list = [...new Set(typeof patterns === 'string' ? [patterns] : patterns)];
    const key = ++entryCount.current;
    entriesRef.current.set(key, { patterns: list, handler });
    for (const pattern of new Set(list.map(serverPattern))) {
      const known = patternsRef.current.get(pattern);
      if (known) known.refs++;
      else {
        patternsRef.current.set(pattern, { id: null, refs: 1 });
        pendingRef.current.push(pattern);
        if (!flushScheduled.current) {
          flushScheduled.current = true;
          queueMicrotask(flushPending);
        }
      }
    }
    return () => {
      if (!entriesRef.current.delete(key)) return;
      for (const pattern of new Set(list.map(serverPattern))) {
        const known = patternsRef.current.get(pattern);
        if (!known || --known.refs > 0) continue;
        patternsRef.current.delete(pattern);
        // A subscription ends when none of its patterns is wanted any more
        if (known.id) {
          const set = subsRef.current.get(known.id);
          set?.delete(pattern);
          if (set && set.size === 0) {
            subsRef.current.delete(known.id);
            sendRef.current({ op: 'unsubscribe', id: known.id });
          }
        }
      }
    };
  }, [flushPending]);

  const onClose = useCallback((handler: CloseHandler) => {
    closeHandlersRef.current.add(handler);
    return () => {
      closeHandlersRef.current.delete(handler);
    };
  }, []);

  const reconnect = useCallback(() => reconnectRef.current(), []);

  const value = useMemo(
    () => ({ status: enabled ? status : ('disconnected' as const), subscribe, onClose, reconnect, protocol, lagged }),
    [enabled, status, subscribe, onClose, reconnect, protocol, lagged],
  );

  return <WsContext.Provider value={value}>{children}</WsContext.Provider>;
}

export function useWebSocket() {
  const ctx = useContext(WsContext);
  if (!ctx) throw new Error('useWebSocket must be used within WebSocketProvider');
  return ctx;
}

/** {@link useWebSocket}, or null outside a {@link WebSocketProvider} (no events then). */
export function useOptionalWebSocket(): WsState | null {
  return useContext(WsContext);
}
