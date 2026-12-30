import { useRef } from 'react';
import { useMorphFrame } from './editor/useMorphFrame';
import { scriptsSandbox } from './editor/previewSafe';

/**
 * A page of the site as the visitor would see it, in a sandboxed iframe (`sandbox={scriptsSandbox(sandbox)}`, no scripts:
 * the Console's CSP does not allow a frame source, so the first page is given as `srcDoc`, later ones are morphed into the loaded frame without reloading it). Images load from the same origin.
 * The height fills the container (at least 24rem); `width` is a number of pixels (centred, never wider than the
 * container) or `'full'`.
 */
export default function PreviewFrame({ html, title, width = 'full', className = '', sandbox }: { html: string; title: string; width?: number | 'full'; className?: string; sandbox?: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const { srcDoc, onLoad } = useMorphFrame(frame, html);
  return (
    <div className={`h-full min-h-[24rem] overflow-auto rounded-xl border border-border bg-white ${className}`}>
      <iframe
        ref={frame}
        onLoad={onLoad}
        title={title}
        data-testid="preview-frame"
        sandbox={scriptsSandbox(sandbox)}
        referrerPolicy="no-referrer"
        srcDoc={srcDoc}
        style={width === 'full' ? undefined : { width }}
        className={`block h-full min-h-[24rem] bg-white ${width === 'full' ? 'w-full' : 'mx-auto max-w-full'}`}
      />
    </div>
  );
}
