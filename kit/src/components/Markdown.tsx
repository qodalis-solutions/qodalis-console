import { useMemo, type ComponentProps } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

const isHttpUrl = (value: unknown): value is string => typeof value === 'string' && /^https?:\/\//i.test(value);
/** A path inside the Console (`/x/flows/runs/1`); `//host` is another site. */
const isInternalPath = (value: unknown): value is string => typeof value === 'string' && /^\/(?!\/)/.test(value);

type PluggableList = NonNullable<ComponentProps<typeof ReactMarkdown>['remarkPlugins']>;

const BASE_REMARK: PluggableList = [remarkGfm];

// The kit's Tailwind tokens, applied to the elements the Markdown produces
const STYLE = [
    'text-sm leading-relaxed text-text break-words [&>*+*]:mt-2.5',
    '[&_h1]:text-xl [&_h2]:text-lg [&_h3]:text-base [&_h4]:text-base [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_h4]:font-semibold [&_h1]:text-heading [&_h2]:text-heading [&_h3]:text-heading [&_h4]:text-heading',
    '[&_a]:text-accent [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5',
    '[&_blockquote]:border-l-[3px] [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-muted',
    '[&_code]:rounded [&_code]:bg-control [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.85em]',
    '[&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-control [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0',
    '[&_hr]:border-border [&_table]:border-collapse [&_th]:border [&_td]:border [&_th]:border-border [&_td]:border-border [&_th]:px-2 [&_td]:px-2 [&_th]:py-1 [&_td]:py-1 [&_th]:text-left',
].join(' ');

export interface MarkdownProps {
    children: string;
    /**
     * Opens a link that points inside the Console (`/x/flows/runs/1`). Without it such a link is shown as plain text.
     */
    onNavigate?(path: string): void;
    /** The address of an internal link (under the Console's base, as `context.hrefFor` gives it); used with `onNavigate`. */
    hrefFor?(path: string): string;
    /** Further remark plugins (`remark-gfm` is always on). */
    remarkPlugins?: PluggableList;
    /** Added to the wrapper. */
    className?: string;
}

/**
 * Markdown as readers see it: GFM (tables, task lists, strikethrough), code, links. An external link opens in a new
 * tab; an internal one goes through `onNavigate` (its `href` comes from `hrefFor`) and without `onNavigate` is plain
 * text. Raw HTML is shown as text, never parsed into the page; an image shows as a link with its alt text (the
 * Console's CSP loads no images from other hosts).
 */
export function Markdown({ children, onNavigate, hrefFor, remarkPlugins, className }: MarkdownProps) {
    const components = useMemo<Components>(
        () => ({
            a: ({ href, title, children: label }) => {
                if (isHttpUrl(href)) {
                    return (
                        <a href={href} title={title} target="_blank" rel="noreferrer">
                            {label}
                        </a>
                    );
                }
                if (isInternalPath(href) && onNavigate) {
                    return (
                        <a
                            href={hrefFor ? hrefFor(href) : href}
                            title={title}
                            onClick={(e) => {
                                if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                                e.preventDefault();
                                onNavigate(href);
                            }}
                        >
                            {label}
                        </a>
                    );
                }
                return <span>{label}</span>;
            },
            img: ({ src, alt }) =>
                isHttpUrl(src) ? (
                    <a href={src} target="_blank" rel="noreferrer">
                        {alt || src}
                    </a>
                ) : (
                    <span>{alt}</span>
                ),
            table: ({ children: rows }) => (
                <div className="qd-md-table max-w-full overflow-x-auto">
                    <table>{rows}</table>
                </div>
            ),
        }),
        [onNavigate, hrefFor],
    );
    const plugins = useMemo(() => [...BASE_REMARK, ...(remarkPlugins ?? [])], [remarkPlugins]);
    return (
        <div className={`${STYLE}${className ? ` ${className}` : ''}`} data-qd-markdown="">
            <ReactMarkdown remarkPlugins={plugins} components={components}>
                {children}
            </ReactMarkdown>
        </div>
    );
}
