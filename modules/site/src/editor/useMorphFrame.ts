import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { morphDocument, swapBlock } from './morph';

/**
 * Shows `html` in a sandboxed iframe without reloading it after the first load: the first html (and any that cannot be morphed)
 * goes in `srcDoc`; later ones are morphed into the loaded document. Put `srcDoc` and `onLoad` on the iframe (call `onLoad` from
 * your own load handler when you have one); `updates` counts the in-place updates (measure overlays again when it changes).
 *
 * `swap(blockId, html)` replaces one block of the loaded document in place (false: nothing was done, render the page instead); the
 * document then differs from `html`, so the next `html` or `seq` change is morphed even when the text is the same as before.
 * Pass a `seq` that changes with every full render.
 */
export function useMorphFrame(frame: RefObject<HTMLIFrameElement | null>, html: string, seq = 0, ownPartId?: string | null) {
  const [srcDoc, setSrcDoc] = useState(html);
  const [updates, setUpdates] = useState(0);
  const applied = useRef(html);
  // a block was swapped in place: the live document is no longer the one of `applied`
  const diverged = useRef(false);
  // the document that finished loading the last srcdoc (null while one is pending)
  const loaded = useRef<Document | null>(null);

  const onLoad = useCallback(() => {
    // a frame that only has its initial blank document (no page in it yet) is not morphed: it gets the srcdoc
    const doc = frame.current?.contentDocument;
    loaded.current = doc?.body?.firstChild ? doc : null;
    diverged.current = false;
  }, [frame]);

  useEffect(() => {
    if (html === applied.current && !diverged.current) return;
    applied.current = html;
    const live = frame.current?.contentDocument;
    if (live && live === loaded.current && live.body) {
      const result = morphDocument(live, new DOMParser().parseFromString(html, 'text/html'));
      if (!result.fallback) {
        diverged.current = false;
        // the morph changed the frame's document (an external system): the parent measures it again
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (result.changed) setUpdates(n => n + 1);
        return;
      }
    }
    loaded.current = null;
    diverged.current = false;
    setSrcDoc(html);
  }, [html, seq, frame]);

  const swap = useCallback((blockId: string, blockHtml: string): boolean => {
    const live = frame.current?.contentDocument;
    if (!live || live !== loaded.current || !live.body || !swapBlock(live, blockId, blockHtml, ownPartId)) return false;
    diverged.current = true;
    setUpdates(n => n + 1);
    return true;
  }, [frame, ownPartId]);

  return { srcDoc, onLoad, updates, swap };
}
