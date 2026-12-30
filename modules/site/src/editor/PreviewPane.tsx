import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { DataRow, SiteBundle } from '@qodalis/site-engine';
import { ErrorState, SkeletonText } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { BUTTON } from '../ui';
import type { PageDraft } from './draft';
import type { Device } from './model';
import { previewBundle, previewHtml } from './preview';
import { DEVICE_WIDTH, PREVIEW_MS, attachPreview, type PreviewAttachment } from './previewAttach';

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
  /** The page's kind and collection (an item page is rendered with the first row of `data`). */
  pageInfo?: { kind: 'page' | 'item'; itemCollection: string | null };
  /** Sample rows by collection id: the lists and the item page are filled with them (the engine's own text for a collection without). */
  data?: Record<string, DataRow[]>;
  /** What goes above the page: the sample data's status, the row switcher and "Refresh data". */
  header?: ReactNode;
  selectedId: string | null;
  /** Bring the selected block into view (the selection came from the outline). */
  scrollToSelected: boolean;
  onSelect: (id: string) => void;
}

type Result = { html: string } | { error: string };

/**
 * The page as the visitor sees it: a sandboxed frame (`allow-same-origin`, no scripts) of the engine's preview of the draft,
 * rendered 150 ms after the last edit. A click on a block selects it; the selection is outlined in the frame without rendering
 * it again, and the scroll position survives a render.
 */
export default function PreviewPane({ bundle, bundleError, onRetry, pageId, draft, path, pageInfo, data, header, device, selectedId, scrollToSelected, onSelect }: PreviewPaneProps) {
  const { t } = useI18n();
  const frame = useRef<HTMLIFrameElement>(null);
  const attached = useRef<PreviewAttachment | null>(null);
  const scroll = useRef(0);
  const latest = useRef({ selectedId, scrollToSelected, onSelect });
  useEffect(() => {
    latest.current = { selectedId, scrollToSelected, onSelect };
  });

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
  const rendered = useRef(render);
  useEffect(() => {
    if (rendered.current === render) return;
    rendered.current = render;
    const timer = setTimeout(() => show(render()), PREVIEW_MS);
    return () => clearTimeout(timer);
  }, [render, show]);

  useEffect(() => {
    attached.current?.setSelected(selectedId, scrollToSelected);
  }, [selectedId, scrollToSelected]);
  useEffect(() => () => attached.current?.dispose(), []);

  /** The frame loaded a document: make it an editing surface again and put the scroll back. */
  const onLoad = useCallback(() => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    attached.current?.dispose();
    attached.current = attachPreview(doc, { onSelect: id => latest.current.onSelect(id) });
    attached.current.setSelected(latest.current.selectedId, false);
    const win = doc.defaultView;
    if (win) {
      if (scroll.current > 0) win.scrollTo?.(0, scroll.current);
      win.addEventListener('scroll', () => {
        scroll.current = win.scrollY;
      });
    }
  }, []);

  const width = DEVICE_WIDTH[device];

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
      <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-border bg-control p-2">
        <iframe
          ref={frame}
          title={t('site.preview.frame')}
          data-testid="preview-frame"
          data-device={device}
          sandbox="allow-same-origin"
          referrerPolicy="no-referrer"
          srcDoc={view.html}
          onLoad={onLoad}
          style={width ? { width } : undefined}
          className={`mx-auto block h-full min-h-[24rem] max-w-full rounded bg-white shadow-sm ${width ? '' : 'w-full'}`}
        />
      </div>
    </div>
  );
}
