import { useCallback, useEffect, useRef, useState } from 'react';

/** Within this many pixels of the end the person is taken to be reading the end. */
const NEAR_END = 80;

/**
 * Keeps a scrolling area at its end while the person is reading the end, and only then: someone who scrolled up to read is
 * not pulled down by what arrives (`behind` says something came, and `jump` goes to the end). `changed` is whatever
 * changes when content arrives.
 */
export function useFollowEnd(changed: unknown) {
  const area = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const [behind, setBehind] = useState(false);

  const onScroll = useCallback(() => {
    const el = area.current;
    if (!el) return;
    atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_END;
    if (atEnd.current) setBehind(false);
  }, []);
  const jump = useCallback(() => {
    const el = area.current;
    atEnd.current = true;
    setBehind(false);
    if (el) el.scrollTop = el.scrollHeight;
  }, []);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    if (atEnd.current) el.scrollTop = el.scrollHeight;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to content that arrived while the person reads above
    else setBehind(true);
  }, [changed]);
  return { area, onScroll, jump, behind };
}
