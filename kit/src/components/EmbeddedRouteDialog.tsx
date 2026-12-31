import { useEffect, useRef, useState } from 'react';
import Modal from './Modal';
import { embedUrl, type EmbedMessage } from '../embed';

export interface EmbeddedRouteDialogProps {
  open: boolean;
  /** The dialog closes (the person closed it, or the page inside sent one of `closeOn`). */
  onClose: () => void;
  title: string;
  /** A route of the Console (`/x/flows/new?site=s1`); `?embed=1` and the Console's base path are added. */
  route: string;
  /** Called with each message the framed page posts (`{ type: 'qd:…', … }`), from the same origin and from that frame only. */
  onMessage?: (message: EmbedMessage) => void;
  /** Message types that close the dialog after `onMessage` saw them (default `qd:flow-closed`). */
  closeOn?: readonly string[];
  /** Shown while the page loads. */
  loadingLabel: string;
}

/** Whether a message event is one the dialog may act on: from our own origin, sent by the frame, with a `qd:` type. */
export function acceptedMessage(event: Pick<MessageEvent, 'origin' | 'source' | 'data'>, frame: Window | null | undefined, origin: string = window.location.origin): EmbedMessage | null {
  if (event.origin !== origin || !frame || event.source !== frame) return null;
  const data = event.data as { type?: unknown } | null;
  if (typeof data !== 'object' || data === null || typeof data.type !== 'string' || !data.type.startsWith('qd:')) return null;
  return data as EmbedMessage;
}

/**
 * A large dialog that shows another page of the Console in a frame of the same origin (the page's own `?embed=1` layout has no sidebar or header). The page reports back with
 * `window.parent.postMessage({ type: 'qd:…' }, origin)`; only messages of this origin that come from this very frame are passed on.
 */
export function EmbeddedRouteDialog({ open, onClose, title, route, onMessage, closeOn = ['qd:flow-closed'], loadingLabel }: EmbeddedRouteDialogProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  const latest = useRef({ onMessage, onClose, closeOn });
  useEffect(() => {
    latest.current = { onMessage, onClose, closeOn };
  });
  const [src] = useState(() => embedUrl(route));

  useEffect(() => {
    if (!open) return;
    const listener = (event: MessageEvent) => {
      const message = acceptedMessage(event, frame.current?.contentWindow);
      if (!message) return;
      latest.current.onMessage?.(message);
      if (latest.current.closeOn.includes(message.type)) latest.current.onClose();
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, [open]);

  return (
    <Modal open={open} onClose={onClose} title={title} size="xl" closeOnBackdrop={false} flush>
      <div className="relative min-h-[24rem] flex-1">
        {!loaded && <p role="status" className="absolute inset-0 flex items-center justify-center text-sm text-muted">{loadingLabel}</p>}
        <iframe ref={frame} title={title} src={src} onLoad={() => setLoaded(true)} className={`absolute inset-0 h-full w-full border-0 bg-surface ${loaded ? '' : 'invisible'}`} />
      </div>
    </Modal>
  );
}
