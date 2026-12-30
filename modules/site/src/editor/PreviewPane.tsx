import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import type { DataRow, SiteBundle } from '@qodalis/site-engine';
import { ErrorState, SkeletonText } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { BUTTON } from '../ui';
import type { PageDraft } from './draft';
import type { Device } from './model';
import { previewBundle, previewHtml } from './preview';
import Canvas, { type CanvasActions, type CanvasApi } from './canvas/Canvas';
import type { FlatRow } from './model';
import { zoomScale, type Zoom } from './layoutModel';
import { DEVICE_WIDTH, PREVIEW_MS } from './previewAttach';
import { useMorphFrame } from './useMorphFrame';
import type { Catalog, PageDocument } from '@qodalis/site-engine';

export interface PreviewPaneProps {
  /** The site as the visitor would get it, every page at its draft (null while it loads). */
  bundle: SiteBundle | null;
  bundleError?: string | null;
  onRetry?: () => void;
  pageId: string;
  /** The editor's draft of the page (it replaces the page in the bundle). */
  draft: PageDraft;
  /** The page's address when it is not in the bundle yet. */
  path?: string;
  device: Device;
  /** How big the page is drawn: a percentage of the device's width, or "fit" (default 100). The frame keeps the device's layout width and is scaled with a CSS transform. */
  zoom?: Zoom;
  /** The page's kind and collection (an item page is rendered with the first row of `data`). */
  pageInfo?: { kind: 'page' | 'item'; itemCollection: string | null };
  /** Sample rows by collection id: the lists and the item page are filled with them (the engine's own text for a collection without). */
  data?: Record<string, DataRow[]>;
  /** What goes above the page: the sample data's status, the row switcher and "Refresh data". */
  header?: ReactNode;
  selectedId: string | null;
  /** Bring the selected block into view (the selection came from the outline). */
  scrollToSelected: boolean;
  /** What the canvas edits and does: the page's document, the catalogue, the outline rows and the editor's actions. */
  canvas: {
    doc: PageDocument;
    catalog: Catalog;
    rows: FlatRow[];
    readOnly: boolean;
    canPaste: boolean;
    actions: CanvasActions;
    /** Filled with the calls the block library makes (drag a block onto the page). */
    apiRef?: MutableRefObject<CanvasApi | null>;
    /** The block a layers row is hovered on, and what the pointer is over in the page. */
    hoveredId?: string | null;
    onHover?: (id: string | null) => void;
  };
}

/** The padding of the stage (`p-2`), in pixels: the width the page has is the stage's inner width. */
const STAGE_PAD = 16;

/** The inner width of an element, kept up to date (0 until it is measured; jsdom never measures). */
function useInnerWidth(ref: React.RefObject<HTMLElement | null>, active: boolean): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !active) return;
    const measure = () => setWidth(Math.max(0, el.clientWidth - STAGE_PAD));
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, active]);
  return width;
}

type Result = { html: string } | { error: string };

/**
 * The page as the visitor sees it: a sandboxed frame (`allow-same-origin`, no scripts) of the engine's preview of the draft,
 * rendered 150 ms after the last edit, with the canvas editing layer over it (selection, hover, toolbar, drag; drawn in the parent,
 * never in the page). The first render is the frame's `srcdoc`; later ones are morphed into the loaded document (nothing reloads:
 * the scroll, the hover and the handlers stay, the overlays are measured again).
 */
export default function PreviewPane({ bundle, bundleError, onRetry, pageId, draft, path, pageInfo, data, header, device, zoom = 100, selectedId, scrollToSelected, canvas }: PreviewPaneProps) {
  const { t } = useI18n();
  const frame = useRef<HTMLIFrameElement>(null);
  const [frameDoc, setFrameDoc] = useState<Document | null>(null);
  // counts the frame's loads and in-place updates: the overlays are measured again once the new page is in
  const [loads, setLoads] = useState(0);
  const scroll = useRef(0);

  const render = useCallback((): Result | null => (bundle ? previewHtml(previewBundle(bundle, { id: pageId, ...draft, ...pageInfo }, path), pageId, data) : null), [bundle, pageId, draft, path, pageInfo, data]);
  // A render that failed keeps the last good page on screen, under the notice
  const [view, setView] = useState<{ html: string; error: string | null }>(() => {
    const first = render();
    return { html: first && 'html' in first ? first.html : '', error: first && 'error' in first ? first.error : null };
  });
  const show = useCallback((next: Result | null) => {
    if (!next) return;
    setView(prev => ('html' in next ? { html: next.html, error: null } : { html: prev.html, error: next.error }));
  }, []);
  const { srcDoc, onLoad: loadedFrame, updates } = useMorphFrame(frame, view.html);
  const rendered = useRef(render);
  useEffect(() => {
    if (rendered.current === render) return;
    rendered.current = render;
    const timer = setTimeout(() => show(render()), PREVIEW_MS);
    return () => clearTimeout(timer);
  }, [render, show]);

  /** The frame loaded a document: make it an editing surface again and put the scroll back. */
  const onLoad = useCallback(() => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    loadedFrame();
    setFrameDoc(doc);
    setLoads(n => n + 1);
    const win = doc.defaultView;
    if (win) {
      if (scroll.current > 0) win.scrollTo?.(0, scroll.current);
      win.addEventListener('scroll', () => {
        scroll.current = win.scrollY;
      });
    }
  }, [loadedFrame]);

  const width = DEVICE_WIDTH[device];
  const stage = useRef<HTMLDivElement>(null);
  const stageWidth = useInnerWidth(stage, !!bundle && zoom === 'fit');
  const scale = zoomScale(zoom, width, stageWidth);

  if (!bundle) {
    return bundleError ? (
      <div className="p-3">
        <ErrorState error={bundleError} onRetry={onRetry} />
      </div>
    ) : (
      <div className="p-3"><SkeletonText lines={6} label={t('site.preview.loading')} /></div>
    );
  }
  return (
    <div className="flex h-full min-h-[24rem] flex-col gap-2">
      {header}
      {view.error && (
        <div role="alert" className="rounded-lg border border-error/40 bg-error/10 px-3 py-2 text-xs text-error">
          <div className="font-medium">{t('site.preview.failed')}</div>
          <div className="break-words">{view.error}</div>
          <button type="button" className={`${BUTTON} mt-2`} onClick={() => show(render())}>{t('site.preview.retry')}</button>
        </div>
      )}
      <Canvas
        frame={frame}
        frameDoc={frameDoc}
        renderKey={`${loads}:${updates}:${device}:${width}:${scale}`}
        scale={scale}
        hoveredId={canvas.hoveredId}
        onHover={canvas.onHover}
        page={canvas.doc}
        catalog={canvas.catalog}
        rows={canvas.rows}
        selectedId={selectedId}
        scrollToSelected={scrollToSelected}
        pageKind={pageInfo?.kind ?? 'page'}
        readOnly={canvas.readOnly}
        canPaste={canvas.canPaste}
        actions={canvas.actions}
        apiRef={canvas.apiRef}
      >
        <div ref={stage} data-testid="preview-stage" className="min-h-0 flex-1 overflow-auto rounded-xl border border-border bg-control p-2">
          {/* The sizer takes the room the scaled page takes (a transform does not), so the stage scrolls as far as the page goes */}
          <div
            data-testid="preview-sizer"
            style={{ width: width ? `${width * scale}px` : '100%', height: '100%' }}
            className={`mx-auto min-h-[24rem] ${scale === 1 ? 'max-w-full' : ''}`}
          >
            <iframe
              ref={frame}
              title={t('site.preview.frame')}
              data-testid="preview-frame"
              data-device={device}
              data-scale={scale}
              sandbox="allow-same-origin"
              referrerPolicy="no-referrer"
              srcDoc={srcDoc}
              onLoad={onLoad}
              style={{
                ...(width ? { width } : scale === 1 ? {} : { width: `${100 / scale}%` }),
                ...(scale === 1 ? {} : { height: `${100 / scale}%`, transform: `scale(${scale})`, transformOrigin: 'top left' }),
                minHeight: `${24 / scale}rem`,
              }}
              className={`block rounded bg-white shadow-sm ${scale === 1 ? `h-full max-w-full ${width ? '' : 'w-full'}` : 'max-w-none'}`}
            />
          </div>
        </div>
      </Canvas>
    </div>
  );
}
