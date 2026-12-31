import { useCallback, useEffect, useRef, useState } from 'react';
import { streamEvents, useApi, useConsole, type StreamEvent } from '@qodalis/console-kit';
import {
  API, continueTurn, decideApproval, errorCode, errorStatus, getConversation, getMessages, sendMessage, stopTurn,
  type Approval, type Attachment, type ConversationInfo, type MessageContext,
} from './api';
import { addUser, emptyView, fromMessages, reduce, type ConversationView, type ToolItem, type ViewItem } from './conversation';

/** The tools that change something: when one answered, the page behind the panel shows its data again. */
const CHANGING = new Set(['change', 'destructive']);
/** While the server restarts the conversation is read again after this wait, doubling up to the cap, until it is back. */
const RESTART_RETRY_MS = 3000;
const RESTART_RETRY_MAX_MS = 30000;

/** A call the person decides: `approve` with the scope and the edited arguments, or `deny` with a reason. */
export interface Decision {
  decision: 'approve' | 'deny';
  scope?: 'once' | 'conversation';
  args?: Record<string, unknown>;
  reason?: string;
}

export interface UseConversationOptions {
  /** Follow the conversation live (the panel); a transcript read in History does not. */
  live?: boolean;
  /** A call that changed something ended: the page behind the panel asks for its data again. */
  onChanged?: () => void;
  /** The turn ended (not: waits for an approval). */
  onTurnEnd?: () => void;
  /** The conversation does not exist (any more): the caller drops the id. */
  onMissing?(): void;
}

/** The titles and classes the events knew and the stored messages do not: carried over when the conversation is read again. */
function withKnown(next: ConversationView, previous: ConversationView): ConversationView {
  const known = new Map(previous.items.flatMap((i): Array<[string, ToolItem]> => (i.kind === 'tool' ? [[i.callId, i]] : [])));
  const items = next.items.map((item): ViewItem => {
    if (item.kind !== 'tool') return item;
    const before = known.get(item.callId);
    return before ? { ...item, title: before.title, cls: item.state === 'waiting' ? item.cls : before.cls } : item;
  });
  return { ...next, items };
}

/**
 * One conversation of the assistant: its stored messages and pending approvals, then the live stream after the last
 * event the server had when it was read (`after=<lastSeq>`), reduced into a view (`conversation.ts`). A reload of the
 * page in the middle of a turn picks the turn up where it is; when a turn ends the stored messages are read again so
 * what a reload would show is what is shown.
 */
export function useConversation(id: string | null, { live = true, onChanged, onTurnEnd, onMissing }: UseConversationOptions = {}) {
  const context = useConsole();
  const api = useApi();
  const [view, setViewState] = useState<ConversationView>(emptyView);
  const viewRef = useRef(view);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [restarting, setRestarting] = useState(false);
  const [streamFrom, setStreamFrom] = useState<number | null>(null);
  /** A conversation this hook made itself: nothing to read yet, and what is shown must not be replaced by an empty read. */
  const fresh = useRef<string | null>(null);
  const changed = useRef(onChanged);
  const turnEnd = useRef(onTurnEnd);
  const missing = useRef(onMissing);
  const restartingRef = useRef(false);
  useEffect(() => { changed.current = onChanged; turnEnd.current = onTurnEnd; missing.current = onMissing; });

  const apply = useCallback((update: (v: ConversationView) => ConversationView) => {
    viewRef.current = update(viewRef.current);
    setViewState(viewRef.current);
  }, []);

  const read = useCallback(
    async (target: string): Promise<{ info: ConversationInfo; next: ConversationView }> => {
      const [info, messages] = await Promise.all([getConversation(api, target), getMessages(api, target)]);
      let next = fromMessages(messages, info.approvals ?? []);
      const status = info.status === 'running' || info.status === 'restarting' ? 'running' : info.status === 'waiting_approval' ? 'waiting_approval' : info.status === 'interrupted' ? 'interrupted' : next.status;
      next = { ...next, status, ...(info.title ? { title: info.title } : {}) };
      return { info, next };
    },
    [api],
  );

  /** Reads the conversation again (after an end of turn, a stale approval, a restart) and keeps what the events knew. */
  const reload = useCallback(async ({ quiet = false }: { quiet?: boolean } = {}) => {
    if (!id) return;
    try {
      const { info, next } = await read(id);
      setLoadError(null);
      apply(previous => ({ ...withKnown(next, previous), lastSeq: Math.max(previous.lastSeq, info.lastSeq), usage: previous.usage, error: next.status === 'idle' || next.status === 'interrupted' ? previous.error : undefined }));
      setRestarting(info.status === 'restarting');
    } catch (error) {
      if (errorStatus(error) === 404) missing.current?.();
      // A server that is down while it restarts is not an error to show: the notice says it
      else if (!quiet) setLoadError(error);
    }
  }, [id, read, apply]);
  const reloadRef = useRef(reload);
  useEffect(() => { reloadRef.current = reload; });

  // The first read of a conversation
  /* eslint-disable react-hooks/set-state-in-effect -- a new conversation resets what the last one showed */
  useEffect(() => {
    setLoadError(null);
    setRestarting(false);
    setStreamFrom(null);
    if (!id) {
      apply(() => emptyView());
      return;
    }
    if (fresh.current === id) {
      // Made here a moment ago: what is shown (the person's first message) stays, and the stream starts at the beginning
      setStreamFrom(0);
      return;
    }
    let cancelled = false;
    setLoading(true);
    apply(() => emptyView());
    read(id)
      .then(({ info, next }) => {
        if (cancelled) return;
        apply(() => ({ ...next, lastSeq: info.lastSeq }));
        setRestarting(info.status === 'restarting');
        setStreamFrom(info.lastSeq);
      })
      .catch(error => {
        if (cancelled) return;
        if (errorStatus(error) === 404) missing.current?.();
        else setLoadError(error);
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [id, read, apply]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const handle = useCallback(
    (event: StreamEvent) => {
      if (event.seq <= viewRef.current.lastSeq) return;
      const data = (event.data ?? {}) as Record<string, unknown>;
      if (event.type === 'tool-result' && data.isError !== true) {
        const call = viewRef.current.items.find((i): i is ToolItem => i.kind === 'tool' && i.callId === data.callId);
        if (call && CHANGING.has(call.cls)) changed.current?.();
      }
      // The server is going down and ends the stream: say so until it is back (the next event of the turn)
      if (event.type === 'restarting') {
        setRestarting(true);
        return;
      }
      apply(v => reduce(v, event));
      setRestarting(false);
      if (event.type === 'done' && data.status !== 'waiting_approval') {
        void reloadRef.current();
        turnEnd.current?.();
      }
    },
    [apply],
  );

  // The live stream, after the last event that was read
  useEffect(() => {
    if (!live || !id || streamFrom === null) return;
    const controller = new AbortController();
    void streamEvents(context, `${API}/conversations/${encodeURIComponent(id)}/events`, { after: streamFrom, signal: controller.signal, onEvent: handle });
    return () => controller.abort();
  }, [live, id, streamFrom, context, handle]);

  // A server that is restarting: read the conversation again until it says otherwise
  useEffect(() => {
    restartingRef.current = restarting;
    if (!restarting || !id) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let wait = RESTART_RETRY_MS;
    const schedule = () => {
      timer = setTimeout(async () => {
        await reloadRef.current({ quiet: true });
        if (stopped) return;
        wait = Math.min(wait * 2, RESTART_RETRY_MAX_MS);
        schedule();
      }, wait);
    };
    schedule();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [restarting, id]);

  /** What a refused request means for the person: `turn_running` is a state, `shutting_down` a restart, the rest is thrown to be shown. */
  const refused = useCallback(
    (error: unknown): boolean => {
      const code = errorCode(error);
      if (code === 'turn_running') {
        apply(v => ({ ...v, status: 'running' }));
        return true;
      }
      if (code === 'shutting_down') {
        setRestarting(true);
        return true;
      }
      if (code === 'approval_stale') {
        void reloadRef.current();
        return true;
      }
      return false;
    },
    [apply],
  );

  /** Marks the next conversation id as made here (see `fresh`). */
  const adopt = useCallback((target: string) => {
    fresh.current = target;
  }, []);

  const send = useCallback(
    async (target: string, text: string, options: { context?: MessageContext; attachments?: Attachment[] } = {}): Promise<boolean> => {
      const files = options.attachments?.map(a => a.name);
      const before = viewRef.current;
      apply(v => ({ ...addUser(v, text, files), status: 'running', error: undefined }));
      try {
        await sendMessage(api, target, { text, ...(options.context ? { context: options.context } : {}), ...(options.attachments?.length ? { attachments: options.attachments } : {}) });
        return true;
      } catch (error) {
        // Nothing was stored: the text stays with the person
        apply(() => before);
        if (refused(error)) return false;
        throw error;
      }
    },
    [api, apply, refused],
  );

  const decide = useCallback(
    async (approval: Approval, decision: Decision): Promise<boolean> => {
      if (!id) return false;
      try {
        await decideApproval(api, id, approval.id, decision);
        return true;
      } catch (error) {
        if (refused(error)) return false;
        throw error;
      }
    },
    [api, id, refused],
  );

  const stop = useCallback(async () => {
    if (id) await stopTurn(api, id);
  }, [api, id]);

  const resume = useCallback(async () => {
    if (!id) return;
    try {
      await continueTurn(api, id);
      apply(v => ({ ...v, status: 'running', error: undefined }));
    } catch (error) {
      if (!refused(error)) throw error;
    }
  }, [api, id, apply, refused]);

  return { view, loading, loadError, restarting, adopt, send, decide, stop, resume, reload };
}
