import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import type { DataRow, SiteBundle } from '@qodalis/site-engine';
import { ErrorState, Modal, ScaledPreview, SkeletonText } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { BUTTON } from '../ui';
import type { PageDraft } from './draft';
import type { Device } from './model';
import { previewBundle, previewHtml } from './preview';
import Canvas, { type CanvasActions, type CanvasApi, type PartRegion } from './canvas/Canvas';
import type { FlatRow } from './model';
import { zoomScale, type Zoom } from './layoutModel';
import { DEVICE_WIDTH, PREVIEW_MS } from './previewAttach';
import { isCurrent, planPartial, renderBlockHtml, type PreviewPart, type PreviewState } from './partialPreview';
import { partPreviewBundle } from './partPreview';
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
  /** Told the scale the page is drawn at (what Fit came to), whenever it changes. */
  onScale?: (scale: number) => void;
  /** The page's kind and collection (an item page is rendered with the first row of `data`). */
  pageInfo?: { kind: 'page' | 'item'; itemCollection: string | null };
  /** Sample rows by collection id: the lists and the item page are filled with them (the engine's own text for a collection without). */
  data?: Record<string, DataRow[]>;
  /** What goes above the page: the sample data's status, the row switcher and "Refresh data". */
  header?: ReactNode;
  /**
   * The part editor: the part being edited. `draft.document` is the part's document and the preview is the neutral shell around it
   * (`partPreviewBundle`); the canvas edits that part's own elements in place and nothing else.
   */
  part?: PreviewPart;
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
    /** The page editor: opens the editor of the header, footer or shared block the page shows. */
    onEditPart?: (part: PartRegion) => void;
    /** The ids of the block packs whose blocks run a script on the live page: the canvas never runs them and says so on those blocks. */
    scriptPacks?: ReadonlySet<string>;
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

/** The frame around the page: a phone and a tablet get rounded corners, a hairline and a soft shadow; the desktop only the hairline. */
const FRAME: Record<Device, string> = {
  mobile: 'rounded-[24px] shadow-lg ring-1 ring-border',
  tablet: 'rounded-[16px] shadow-lg ring-1 ring-border',
  desktop: 'rounded-sm ring-1 ring-border',
};

type Result = { html: string; scripts: { html: string; sandbox: string } } | { error: string };

/**
 * The page as the visitor sees it: a sandboxed frame (`allow-same-origin`, no scripts) of the engine's preview of the draft,
 * rendered 150 ms after the last edit, with the canvas editing layer over it (selection, hover, toolbar, drag; drawn in the parent,
 * never in the page). The first render is the frame's `srcdoc`; later ones are morphed into the loaded document (nothing reloads:
 * the scroll, the hover and the handlers stay, the overlays are measured again).
 */
export default function PreviewPane({ bundle, bundleError, onRetry, pageId, draft, path, pageInfo, data, header, part, device, zoom = 100, onScale, selectedId, scrollToSelected, canvas }: PreviewPaneProps) {
  const { t } = useI18n();
  const frame = useRef<HTMLIFrameElement>(null);
  const [frameDoc, setFrameDoc] = useState<Document | null>(null);
  // counts the frame's loads and in-place updates: the overlays are measured again once the new page is in
  const [loads, setLoads] = useState(0);
  const scroll = useRef(0);
  // The page as published, in the frame that runs scripts (they never run in the canvas): set when "Preview with scripts" is chosen
  const [withScripts, setWithScripts] = useState<{ html: string; sandbox: string } | null>(null);

  const render = useCallback((): Result | null => {
    if (!bundle) return null;
    if (part) {
      const shell = partPreviewBundle(bundle, { ...part, document: draft.document }, part.placeholder);
      return previewHtml(shell.bundle, shell.pageId, data);
    }
    return previewHtml(previewBundle(bundle, { id: pageId, ...draft, ...pageInfo }, path), pageId, data);
  }, [bundle, pageId, draft, path, pageInfo, data, part]);
  // A render that failed keeps the last good page on screen, under the notice (`seq` counts the full renders)
  const [view, setView] = useState<{ html: string; error: string | null; seq: number }>(() => {
    const first = render();
    return { html: first && 'html' in first ? first.html : '', error: first && 'error' in first ? first.error : null, seq: 0 };
  });
  const show = useCallback((next: Result | null) => {
    if (!next) return;
    setView(prev => ('html' in next ? { html: next.html, error: null, seq: prev.seq + 1 } : { ...prev, error: next.error }));
  }, []);
  const { srcDoc, onLoad: loadedFrame, updates, swap } = useMorphFrame(frame, view.html, view.seq, part?.id);

  // What the frame shows (null: not known, the next update renders the whole page), and the newest inputs of a render
  const state = useMemo<PreviewState | null>(() => (bundle ? { bundle, pageId, draft, path, pageInfo, data, ...(part ? { part } : {}) } : null), [bundle, pageId, draft, path, pageInfo, data, part]);
  const shown = useRef<PreviewState | null>(null);
  const latest = useRef({ render, state });
  useEffect(() => {
    latest.current = { render, state };
  });
  useEffect(() => {
    if (!view.error && view.html) shown.current = latest.current.state;
    // only the page the frame starts with
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** Brings the frame to the newest draft: one block when only the content of one block changed, else the whole page. */
  const refresh = useCallback((whole = false) => {
    const { render: renderNow, state: next } = latest.current;
    if (!next) return;
    // nothing differs from what the frame shows (an edit that ended without a change, a commit that was rendered already)
    if (!whole && isCurrent(shown.current, next)) return;
    const id = whole ? null : planPartial(shown.current, next);
    const html = id ? renderBlockHtml(next, id) : null;
    if (id && html !== null && swap(id, html)) {
      shown.current = next;
      setView(prev => (prev.error ? { ...prev, error: null } : prev));
      return;
    }
    const result = renderNow();
    shown.current = result && 'html' in result ? next : null;
    show(result);
  }, [swap, show]);

  // While a piece of text is edited in the page nothing is rendered into it: the render waits for the end of the edit
  const editing = useRef(false);
  const pending = useRef(false);
  const onEditing = useCallback((active: boolean) => {
    editing.current = active;
    // a commit changes the draft in this very moment: the render that waited goes in once that draft is known
    if (!active && pending.current) {
      pending.current = false;
      setTimeout(refresh, 0);
    }
  }, [refresh]);
  const rendered = useRef(render);
  useEffect(() => {
    if (rendered.current === render) return;
    rendered.current = render;
    const timer = setTimeout(() => {
      if (editing.current) pending.current = true;
      else refresh();
    }, PREVIEW_MS);
    return () => clearTimeout(timer);
  }, [render, refresh]);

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
  useEffect(() => {
    onScale?.(scale);
  }, [scale, onScale]);

  const percent = Math.round(scale * 100);
  const widthLabel = width
    ? (scale === 1 ? t('site.canvas.stage.width', { width: String(width) }) : t('site.canvas.stage.widthZoom', { width: String(width), zoom: percent }))
    : (scale === 1 ? t('site.canvas.stage.full') : t('site.canvas.stage.fullZoom', { zoom: percent }));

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
          <button type="button" className={`${BUTTON} mt-2`} onClick={() => refresh(true)}>{t('site.preview.retry')}</button>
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
        ownPartId={part?.id}
        onEditPart={canvas.onEditPart}
        scriptPacks={canvas.scriptPacks}
        readOnly={canvas.readOnly}
        canPaste={canvas.canPaste}
        actions={canvas.actions}
        apiRef={canvas.apiRef}
        onEditing={onEditing}
      >
        <div ref={stage} data-testid="preview-stage" className="min-h-0 flex-1 overflow-auto rounded-xl border border-border bg-background p-2">
          {/* The sizer takes the room the scaled page takes (a transform does not), so the stage scrolls as far as the page goes; it carries the device frame */}
          <div
            data-testid="preview-sizer"
            data-device-frame={device}
            style={{ width: width ? `${width * scale}px` : '100%', height: '100%' }}
            className={`mx-auto min-h-[24rem] overflow-hidden transition-[width] duration-200 ease-out motion-reduce:transition-none ${!width && scale === 1 ? 'max-w-full' : ''} ${FRAME[device]}`}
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
              className={`block bg-white ${scale === 1 ? `h-full ${width ? 'max-w-none' : 'w-full max-w-full'}` : 'max-w-none'}`}
            />
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-center gap-3 pt-1">
          <p data-testid="preview-width-label" className="text-center text-xs tabular-nums text-muted">{widthLabel}</p>
          <button
            type="button"
            className={BUTTON}
            title={t('site.preview.withScriptsHint')}
            onClick={() => {
              const now = render();
              if (now && 'scripts' in now) setWithScripts(now.scripts);
            }}
          >
            {t('site.preview.withScripts')}
          </button>
        </div>
      </Canvas>
      {withScripts && (
        <Modal open title={t('site.preview.withScripts')} size="xl" onClose={() => setWithScripts(null)}>
          <div className="flex h-full min-h-[24rem] flex-col gap-2">
          <p className="text-xs text-muted">{t('site.preview.withScriptsHint')}</p>
          <div className="min-h-0 flex-1"><ScaledPreview html={withScripts.html} sandbox={withScripts.sandbox} devices={['desktop', 'tablet', 'phone']} height="fill" title={t('site.preview.withScriptsTitle')} /></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
