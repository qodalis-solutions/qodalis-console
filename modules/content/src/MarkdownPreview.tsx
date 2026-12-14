import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

const REMARK = [remarkGfm];

const isHttpUrl = (value: unknown): value is string => typeof value === 'string' && /^https?:\/\//i.test(value);

const COMPONENTS: Components = {
  a: ({ href, title, children }) =>
    isHttpUrl(href) ? <a href={href} title={title} target="_blank" rel="noopener noreferrer nofollow">{children}</a> : <span>{children}</span>,
  // The Console's CSP loads no images from other hosts: an image shows as a link with its alt text
  img: ({ src, alt }) => (isHttpUrl(src) ? <a href={src} target="_blank" rel="noopener noreferrer nofollow">{alt || src}</a> : <span>{alt}</span>),
  table: ({ children }) => <div className="content-table"><table>{children}</table></div>,
};

/** The article's markdown as readers will see it. Raw HTML is skipped (never parsed into the page). */
export default function MarkdownPreview({ text, empty }: { text: string; empty: string }) {
  if (!text.trim()) return <p className="text-sm text-subtle">{empty}</p>;
  return (
    <div className="content-preview" data-testid="markdown-preview">
      <ReactMarkdown remarkPlugins={REMARK} components={COMPONENTS}>{text}</ReactMarkdown>
    </div>
  );
}
