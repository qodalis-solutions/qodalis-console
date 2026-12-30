/**
 * A page of the site as the visitor would see it, in a sandboxed iframe (`sandbox="allow-same-origin"`, no scripts:
 * the Console's CSP does not allow a frame source, so the page is given as `srcDoc`). Images load from the same origin.
 * The height fills the container (at least 24rem); `width` is a number of pixels (centred, never wider than the
 * container) or `'full'`.
 */
export default function PreviewFrame({ html, title, width = 'full', className = '' }: { html: string; title: string; width?: number | 'full'; className?: string }) {
  return (
    <div className={`h-full min-h-[24rem] overflow-auto rounded-xl border border-border bg-white ${className}`}>
      <iframe
        title={title}
        data-testid="preview-frame"
        sandbox="allow-same-origin"
        referrerPolicy="no-referrer"
        srcDoc={html}
        style={width === 'full' ? undefined : { width }}
        className={`block h-full min-h-[24rem] bg-white ${width === 'full' ? 'w-full' : 'mx-auto max-w-full'}`}
      />
    </div>
  );
}
