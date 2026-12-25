import { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback, type ReactNode } from 'react';
import { buildWebSocketUrl } from '../api/client';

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
/** v1 starts in parallel when v2 has not opened after this long (an older server may leave the v2 path hanging); the first to open is kept. */
export const RACE_V1_AFTER_MS = 1000;

/** Does `pattern` (`*`, `job:*`, `flow:run-failed`) match event type `type`? The bus's own rule: a trailing `*` is a prefix. */
export function matchesPattern(pattern: string, type: string): boolean {
  if (pattern === '*') return true;
  if (pattern.endsWith('*')) return type.startsWith(pattern.slice(0, -1));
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
  const patternsRef = useRef(new Map<string, { id: string; refs: number }>());
  const patternCount = useRef(0);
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
    // Protocol 2 first; a server that refuses the upgrade (an older one) is spoken to in v1 from then on
    let version: 1 | 2 = 2;

    const scheduleReconnect = (delay = reconnectDelay(attempt)) => {
      if (disposed) return;
      setStatus('reconnecting');
      attempt++;
      retryTimer = setTimeout(() => void connect(), delay);
    };

    const deliver = (event: EventEnvelope, ids: readonly string[] | null) => {
      for (const entry of [...entriesRef.current.values()]) {
        const wanted = ids
          ? entry.patterns.some(p => { const id = patternsRef.current.get(p)?.id; return id !== undefined && ids.includes(id); })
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
    // While the protocol is not settled, a v1 socket may race the v2 one (see RACE_V1_AFTER_MS)
    let racer: WebSocket | null = null;
    let raceTimer: ReturnType<typeof setTimeout> | undefined;
    let v2Refused = false;
    // Once v2 has opened, a later failure is the server being down, not an older server
    let v2Ever = false;

    const detach = (socket: WebSocket) => {
      socket.onopen = socket.onclose = socket.onmessage = socket.onerror = null;
    };
    const stopRacer = () => {
      clearTimeout(raceTimer);
      v2Refused = false;
      if (racer) {
        detach(racer);
        racer.close();
        racer = null;
      }
    };

    const opened = (socket: WebSocket, mine: 1 | 2) => {
      setStatus('connected');
      setProtocol(mine);
      // v1 has no frames: the server sends everything and the patterns are matched here
      if (mine === 2) {
        sendRef.current = frame => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(frame)); };
        // Every subscription is sent again on a new connection
        for (const [pattern, { id }] of patternsRef.current) sendRef.current({ op: 'subscribe', id, patterns: [pattern] });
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

    /** v1 started while v2 has not answered: whichever opens first is kept. */
    const startRacer = async () => {
      if (disposed || version !== 2 || racer) return;
      let url: string | null;
      try {
        url = await buildWebSocketUrl(EVENTS_V1_PATH);
      } catch {
        return; // the v2 attempt carries on alone
      }
      if (!url || disposed || version !== 2 || racer || (ws && ws.readyState === WebSocket.OPEN)) return;
      const socket = new WebSocket(url);
      racer = socket;
      socket.onopen = () => {
        // v1 answered first: speak v1 from now on and let the v2 attempt go
        racer = null;
        clearTimeout(raceTimer);
        version = 1;
        if (ws) {
          detach(ws);
          ws.close();
        }
        ws = socket;
        socket.onmessage = e => dispatch(e.data);
        socket.onclose = (e: CloseEvent) => closed(socket, e);
        opened(socket, 1);
      };
      socket.onclose = () => {
        racer = null;
        // v2 was refused too: nothing answers, try again later
        if (v2Refused) {
          v2Refused = false;
          scheduleReconnect();
        }
      };
      socket.onerror = () => socket.close();
    };

    const connect = async () => {
      // A fresh single-use ticket per attempt (see buildWebSocketUrl)
      let url: string | null;
      connecting = true;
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
      let isOpen = false;
      const mine = version;
      // An older server may leave the v2 path hanging instead of refusing it: v1 races it after a second
      if (mine === 2 && !v2Ever) raceTimer = setTimeout(() => void startRacer(), RACE_V1_AFTER_MS);

      socket.onopen = () => {
        isOpen = true;
        v2Ever ||= mine === 2;
        stopRacer(); // v2 is preferred
        opened(socket, mine);
      };
      socket.onmessage = e => dispatch(e.data);
      socket.onclose = (e: CloseEvent) => {
        // The upgrade to v2 never completed: an older server
        if (mine === 2 && !isOpen && !v2Ever) {
          clearTimeout(raceTimer);
          if (ws === socket) ws = null;
          if (racer) {
            v2Refused = true; // the racing v1 socket carries on
          } else {
            version = 1;
            scheduleReconnect(0);
          }
          return;
        }
        closed(socket, e);
      };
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
      stopRacer();
      if (ws) {
        ws.onclose = null;
        ws.close();
        ws = null;
      }
    };
  }, [enabled]);

  const subscribe = useCallback((patterns: string | readonly string[], handler: EventHandler) => {
    const list = [...new Set(typeof patterns === 'string' ? [patterns] : patterns)];
    const key = ++entryCount.current;
    entriesRef.current.set(key, { patterns: list, handler });
    for (const pattern of list) {
      const known = patternsRef.current.get(pattern);
      if (known) known.refs++;
      else {
        const id = `p${++patternCount.current}`;
        patternsRef.current.set(pattern, { id, refs: 1 });
        sendRef.current({ op: 'subscribe', id, patterns: [pattern] });
      }
    }
    return () => {
      if (!entriesRef.current.delete(key)) return;
      for (const pattern of list) {
        const known = patternsRef.current.get(pattern);
        if (!known) continue;
        if (--known.refs <= 0) {
          patternsRef.current.delete(pattern);
          sendRef.current({ op: 'unsubscribe', id: known.id });
        }
      }
    };
  }, []);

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
