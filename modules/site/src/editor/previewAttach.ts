/** The preview is rendered this long after the last edit. */
export const PREVIEW_MS = 150;
/** The width of the device frame in pixels (desktop: the whole column). */
export const DEVICE_WIDTH: Record<'mobile' | 'tablet' | 'desktop', number | null> = { mobile: 390, tablet: 820, desktop: null };

export interface PreviewHandlers {
  /** A block of the page was clicked (the innermost one under the click). */
  onSelect: (id: string) => void;
}

export interface PreviewAttachment {
  /** Outlines a block (null: none) without rendering the frame again; `scroll` brings it into view. */
  setSelected: (id: string | null, scroll?: boolean) => void;
  dispose: () => void;
}

const COLOR = '#2563eb';
const STYLE_ATTR = 'data-qd-editor';

const isElement = (node: unknown): node is Element => !!node && (node as Node).nodeType === 1;

/** The innermost block element at or above `node`. */
function blockOf(node: unknown): Element | null {
  const el = isElement(node) ? node : (node as Node | null)?.parentElement ?? null;
  return el?.closest?.('[data-block-id]') ?? null;
}

/**
 * Makes the page document of the preview frame an editing surface: one `<style>` for the hover and selection outlines (created in
 * the parent, allowed with `allow-same-origin`), a capturing click listener that selects the block under the click and stops the
 * click (links and buttons do nothing), and a submit listener that stops forms.
 */
export function attachPreview(doc: Document, handlers: PreviewHandlers): PreviewAttachment {
  const style = doc.createElement('style');
  style.setAttribute(STYLE_ATTR, '');
  const rules = (id: string | null) =>
    `[data-block-id]{cursor:pointer}[data-block-id]:hover{outline:1px dashed ${COLOR};outline-offset:-2px}${
      id ? `[data-block-id="${id.replace(/["\\]/g, '')}"]{outline:2px solid ${COLOR};outline-offset:-2px}` : ''
    }`;
  style.textContent = rules(null);
  (doc.head ?? doc.documentElement).appendChild(style);

  const onClick = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    const block = blockOf(event.target);
    const id = block?.getAttribute('data-block-id');
    if (id) handlers.onSelect(id);
  };
  const onSubmit = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  doc.addEventListener('click', onClick, true);
  doc.addEventListener('submit', onSubmit, true);

  return {
    setSelected(id, scroll = false) {
      style.textContent = rules(id);
      if (id && scroll) {
        const el = doc.querySelector(`[data-block-id="${id.replace(/["\\]/g, '')}"]`);
        el?.scrollIntoView?.({ block: 'nearest' });
      }
    },
    dispose() {
      doc.removeEventListener('click', onClick, true);
      doc.removeEventListener('submit', onSubmit, true);
      style.remove();
    },
  };
}
