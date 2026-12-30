import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { morphDocument } from './morph';

/**
 * Shows `html` in a sandboxed iframe without reloading it after the first load: the first html (and any that cannot be morphed)
 * goes in `srcDoc`; later ones are morphed into the loaded document. Put `srcDoc` and `onLoad` on the iframe (call `onLoad` from
 * your own load handler when you have one); `updates` counts the in-place updates (measure overlays again when it changes).
 */
export function useMorphFrame(frame: RefObject<HTMLIFrameElement | null>, html: string) {
  const [srcDoc, setSrcDoc] = useState(html);
  const [updates, setUpdates] = useState(0);
  const applied = useRef(html);
  // the document that finished loading the last srcdoc (null while one is pending)
  const loaded = useRef<Document | null>(null);

  const onLoad = useCallback(() => {
    // a frame that only has its initial blank document (no page in it yet) is not morphed: it gets the srcdoc
    const doc = frame.current?.contentDocument;
    loaded.current = doc?.body?.firstChild ? doc : null;
  }, [frame]);

  useEffect(() => {
    if (html === applied.current) return;
    applied.current = html;
    const live = frame.current?.contentDocument;
    if (live && live === loaded.current && live.body) {
      const result = morphDocument(live, new DOMParser().parseFromString(html, 'text/html'));
      if (!result.fallback) {
        // the morph changed the frame's document (an external system): the parent measures it again
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (result.changed) setUpdates(n => n + 1);
        return;
      }
    }
    loaded.current = null;
    setSrcDoc(html);
  }, [html, frame]);

  return { srcDoc, onLoad, updates };
}
