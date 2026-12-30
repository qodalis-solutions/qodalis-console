import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useKitText } from '../i18n/text';

export type PreviewDevice = 'desktop' | 'tablet' | 'phone';

/** The layout width each device shows the page at. */
const WIDTH: Record<PreviewDevice, number> = { desktop: 1280, tablet: 820, phone: 390 };
const LABEL = { desktop: 'previewDesktop', tablet: 'previewTablet', phone: 'previewPhone' } as const;

export interface ScaledPreviewProps {
  /** The page, as the frame's `srcdoc`. */
  html: string;
  title: string;
  /** The frame's `sandbox` (`''`: no scripts; never give `allow-same-origin` for a page that is not the Console's own). */
  sandbox: string;
  /** The devices offered (default: desktop and phone). */
  devices?: readonly PreviewDevice[];
  device?: PreviewDevice;
  /** `fill`: the preview takes the height of its parent (the parent needs one) and the page is as tall as that; a number is the page's height in pixels. Default 800. */
  height?: number | 'fill';
  /** A short label before the toggle. */
  caption?: string;
  /** Controls of the caller (a page select, colour scheme chips, ...) on the same row as the device toggle, before it; the row wraps on a narrow screen. */
  toolbar?: ReactNode;
  className?: string;
}

/**
 * A page shown as a browser would lay it out at the device's width (1280, 820 or 390 px) and scaled down to fit the room, so the
 * whole page is seen without scrolling and a site shows its desktop layout in a narrow box; with a Desktop / Tablet / Phone toggle.
 */
export function ScaledPreview({ html, title, sandbox, devices = ['desktop', 'phone'], device: first, height = 800, caption, toolbar, className = '' }: ScaledPreviewProps) {
  const { t } = useKitText();
  const [device, setDevice] = useState<PreviewDevice>(first ?? devices[0]);
  const [size, setSize] = useState({ w: 640, h: 480 });
  const observer = useRef<ResizeObserver | null>(null);
  const box = useCallback((el: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth || 640, h: el.clientHeight || 480 });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    observer.current = new ResizeObserver(measure);
    observer.current.observe(el);
  }, []);
  useEffect(() => () => observer.current?.disconnect(), []);

  const width = WIDTH[device];
  const scale = Math.min(1, size.w / width);
  const page = height === 'fill' ? Math.max(200, Math.round(size.h / scale)) : height;
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${height === 'fill' ? 'h-full' : ''} ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        {caption && <p className="mr-auto text-xs text-subtle">{caption}</p>}
        {toolbar && <div data-testid="scaled-preview-toolbar" className="mr-auto flex min-w-0 flex-wrap items-center gap-2">{toolbar}</div>}
        <div role="group" aria-label={title} className={`inline-flex overflow-hidden rounded-lg border border-border text-xs ${caption || toolbar ? '' : 'ml-auto'}`}>
          {devices.map(d => (
            <button key={d} type="button" aria-pressed={device === d} onClick={() => setDevice(d)} className={`px-2.5 py-1 ${device === d ? 'bg-primary/15 text-heading' : 'text-muted hover:bg-control-hover'}`}>{t(LABEL[d])}</button>
          ))}
        </div>
      </div>
      <div ref={box} data-testid="scaled-preview" data-device={device} data-scale={scale} className={`w-full overflow-hidden rounded-lg border border-border bg-white ${height === 'fill' ? 'min-h-0 flex-1' : ''}`} style={height === 'fill' ? undefined : { height: page * scale }}>
        <iframe
          title={title}
          sandbox={sandbox}
          srcDoc={html}
          scrolling="no"
          referrerPolicy="no-referrer"
          className="block border-0 bg-white"
          style={{ width, height: page, transform: `scale(${scale})`, transformOrigin: 'top left' }}
        />
      </div>
    </div>
  );
}
