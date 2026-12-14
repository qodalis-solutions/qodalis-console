/** Blocks everything but inline styles and data: images: an email shown here cannot load anything from the network. */
const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:"><base target="_blank">`;

/**
 * An email's HTML as the recipient would see it, in a sandboxed iframe: `sandbox=""` (no scripts, no forms, no
 * same-origin access, no navigation) and a content security policy that blocks remote content (tracking pixels). The
 * frame has a white background whatever the Console's theme, as mail clients do.
 */
export default function HtmlFrame({ html, title, className = 'h-[28rem]' }: { html: string; title: string; className?: string }) {
  return (
    <iframe
      title={title}
      data-testid="html-frame"
      sandbox=""
      referrerPolicy="no-referrer"
      srcDoc={`${CSP}${html}`}
      className={`w-full ${className} bg-white rounded-lg border border-border`}
    />
  );
}
