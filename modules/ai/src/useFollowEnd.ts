import { createContext, useCallback, useEffect, useRef, useState } from 'react';

/** Within this many pixels of the end the person is taken to be reading the end. */
const NEAR_END = 80;

/** Whether the person is reading the end of the conversation (a card that arrives scrolls into view only then). */
export const AtEndContext = createContext<() => boolean>(() => true);

/**
 * Keeps a scrolling area at its end while the person is reading the end, and only then: someone who scrolled up to read is
 * not pulled down by what arrives (`behind` says something came, and `jump` goes to the end). `changed` is whatever
 * changes when content arrives; `resetKey` (the conversation shown) puts the area back at the end when it changes. The
 * area's first child holds the content: when it grows without a new item (a notice, an opened row) the end is followed too.
 */
export function useFollowEnd(changed: unknown, resetKey?: unknown) {
  const node = useRef<HTMLDivElement | null>(null);
  const observer = useRef<ResizeObserver | undefined>(undefined);
  const atEnd = useRef(true);
  const [behind, setBehind] = useState(false);

  const area = useCallback((el: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = undefined;
    node.current = el;
    if (el?.firstElementChild && typeof ResizeObserver !== 'undefined') {
      observer.current = new ResizeObserver(() => {
        if (atEnd.current && node.current) node.current.scrollTop = node.current.scrollHeight;
      });
      observer.current.observe(el.firstElementChild);
    }
  }, []);
  const onScroll = useCallback(() => {
    const el = node.current;
    if (!el) return;
    atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_END;
    if (atEnd.current) setBehind(false);
  }, []);
  const jump = useCallback(() => {
    atEnd.current = true;
    setBehind(false);
    if (node.current) node.current.scrollTop = node.current.scrollHeight;
  }, []);
  const isAtEnd = useCallback(() => atEnd.current, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new conversation starts at its end
    jump();
  }, [resetKey, jump]);
  useEffect(() => {
    const el = node.current;
    if (!el) return;
    if (atEnd.current) el.scrollTop = el.scrollHeight;
    else setBehind(true);
  }, [changed]);
  return { area, onScroll, jump, behind, isAtEnd };
}
