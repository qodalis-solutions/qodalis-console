import { ancestorChain, type Point } from './canvas/geometry';

/** The preview is rendered this long after the last edit. */
export const PREVIEW_MS = 150;
/** The layout width of the device frame in pixels (a wider stage shows it at 100%, a narrower one scales it with Fit). */
export const DEVICE_WIDTH: Record<'mobile' | 'tablet' | 'desktop', number | null> = { mobile: 390, tablet: 820, desktop: 1280 };

/** The pointer in the frame document's own coordinates (the viewport of the frame, before any scale). */
export interface FramePointer extends Point {
  button: number;
  pointerId: number;
}

export interface PreviewHandlers {
  /** A click: `chain` is the path to the innermost block under it (outermost first; empty outside any block). The click is stopped. */
  onClick: (chain: string[], at: FramePointer, event: MouseEvent) => void;
  /** `target` is the element under the pointer. */
  onMove?: (chain: string[], at: FramePointer, target: Element | null) => void;
  /** A double click: `target` is the element under it (the canvas decides what that edits). */
  onDoubleClick?: (target: Element | null, chain: string[], at: FramePointer, event: MouseEvent) => void;
  /** The pointer left the page. */
  onLeave?: () => void;
  onDown?: (chain: string[], at: FramePointer, event: MouseEvent) => void;
  onContextMenu?: (chain: string[], at: FramePointer, event: MouseEvent) => void;
  /** A key pressed while the focus is in the frame (not in one of the page's own fields). */
  onKey?: (event: KeyboardEvent) => void;
}

export interface PreviewAttachment {
  /** Brings a block into view in the frame (the outline of the selection is drawn by the canvas overlay, in the parent). */
  setSelected: (id: string | null, scroll?: boolean) => void;
  /** Whether the text of the page may be edited here: the text cursor over editable text (it is the pointer cursor in parts, which are not). */
  setEditable: (editable: boolean) => void;
  dispose: () => void;
}

const STYLE_ATTR = 'data-qd-editor';
const EDITING = '[contenteditable]:not([contenteditable="false"])';
const FIELDS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

const targetOf = (event: Event): Element | null => {
  const node = event.target as Node | null;
  return node && node.nodeType === 1 ? (node as Element) : (node?.parentElement ?? null);
};
const pointerOf = (event: MouseEvent): FramePointer => ({ x: event.clientX, y: event.clientY, button: event.button, pointerId: (event as PointerEvent).pointerId ?? 1 });

/**
 * Makes the page document of the preview frame an editing surface from the parent: a capturing click listener (selects, and stops
 * links and buttons), a submit stopper, and listeners that report the pointer (hover, press, context menu) and the keys, so the
 * canvas can draw its overlays in the parent. The only thing put in the page is a `<style>` with the cursor.
 */
export function attachPreview(doc: Document, handlers: PreviewHandlers, ownPartId?: string | null): PreviewAttachment {
  const style = doc.createElement('style');
  style.setAttribute(STYLE_ATTR, '');
  // the part being edited (the part editor) is not foreign: its text is edited in place like the page's own
  const foreign = ownPartId ? `[data-qs-part]:not([data-qs-part="${ownPartId.replace(/["\\]/g, '')}"])` : '[data-qs-part]';
  const cursors = (editable: boolean) => `[data-block-id]{cursor:pointer}${editable ? `[data-qs-field]{cursor:text}${foreign} [data-qs-field]{cursor:pointer}` : ''}`;
  style.textContent = cursors(false);
  (doc.head ?? doc.documentElement).appendChild(style);

  const chainOf = (event: Event) => ancestorChain(targetOf(event));
  const onClick = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    const e = event as MouseEvent;
    handlers.onClick(chainOf(event), pointerOf(e), e);
  };
  const onSubmit = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const onMove = (event: Event) => handlers.onMove?.(chainOf(event), pointerOf(event as MouseEvent), targetOf(event));
  const onDouble = (event: Event) => {
    const e = event as MouseEvent;
    handlers.onDoubleClick?.(targetOf(event), chainOf(event), pointerOf(e), e);
  };
  const onLeave = () => handlers.onLeave?.();
  const onDown = (event: Event) => {
    const e = event as MouseEvent;
    if (e.button === 0) handlers.onDown?.(chainOf(event), pointerOf(e), e);
  };
  const onContext = (event: Event) => {
    // the browser's own menu stays where text is being edited (paste, spelling)
    if (!targetOf(event)?.closest?.(EDITING)) event.preventDefault();
    const e = event as MouseEvent;
    handlers.onContextMenu?.(chainOf(event), pointerOf(e), e);
  };
  const onKey = (event: Event) => {
    if (targetOf(event)?.closest?.(FIELDS)) return;
    handlers.onKey?.(event as KeyboardEvent);
  };
  const root = doc.documentElement;
  doc.addEventListener('click', onClick, true);
  doc.addEventListener('submit', onSubmit, true);
  doc.addEventListener('dblclick', onDouble, true);
  doc.addEventListener('pointermove', onMove);
  doc.addEventListener('pointerdown', onDown);
  doc.addEventListener('contextmenu', onContext, true);
  doc.addEventListener('keydown', onKey, true);
  root?.addEventListener('pointerleave', onLeave);

  return {
    setEditable(editable) {
      style.textContent = cursors(editable);
    },
    setSelected(id, scroll = false) {
      if (id && scroll) {
        const el = doc.querySelector(`[data-block-id="${id.replace(/["\\]/g, '')}"]`);
        el?.scrollIntoView?.({ block: 'nearest' });
      }
    },
    dispose() {
      doc.removeEventListener('click', onClick, true);
      doc.removeEventListener('submit', onSubmit, true);
      doc.removeEventListener('dblclick', onDouble, true);
      doc.removeEventListener('pointermove', onMove);
      doc.removeEventListener('pointerdown', onDown);
      doc.removeEventListener('contextmenu', onContext, true);
      doc.removeEventListener('keydown', onKey, true);
      root?.removeEventListener('pointerleave', onLeave);
      style.remove();
    },
  };
}
