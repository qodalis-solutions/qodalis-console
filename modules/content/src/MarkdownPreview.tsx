import { Markdown } from '@qodalis/console-kit';

/** The article's markdown as readers will see it. Raw HTML is skipped (never parsed into the page). */
export default function MarkdownPreview({ text, empty }: { text: string; empty: string }) {
  if (!text.trim()) return <p className="text-sm text-subtle">{empty}</p>;
  return (
    <div className="content-preview" data-testid="markdown-preview">
      <Markdown>{text}</Markdown>
    </div>
  );
}
