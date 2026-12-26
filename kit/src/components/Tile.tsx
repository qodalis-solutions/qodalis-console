import type { ComponentType, ReactNode } from 'react';
import { CARD_CLASS } from './Panel';

/** What a link component of a {@link Tile} receives: the target and what to draw. */
export interface TileLinkProps {
    to: string;
    className?: string;
    children?: ReactNode;
    'data-testid'?: string;
}

const PlainLink = ({ to, ...props }: TileLinkProps) => <a href={to} {...props} />;

export interface TileProps {
    label: string;
    value: ReactNode;
    /** A line of context under the value. */
    hint?: ReactNode;
    tone?: 'error' | 'warning';
    /** Makes the tile a link. */
    to?: string;
    /** The link to draw `to` with: `ExtensionLink` in an extension, the router's `Link` in a page (a plain `<a>` by default). */
    link?: ComponentType<TileLinkProps>;
    /** The tooltip of the value. */
    title?: string;
    testId?: string;
}

/** One number: a label, the value (`data-testid="tile-value"`) and a line of context; a link when `to` is set. */
export default function Tile({ label, value, hint, tone, to, link: Link = PlainLink, title, testId }: TileProps) {
    const color = tone === 'error' ? 'text-error' : tone === 'warning' ? 'text-warning' : 'text-heading';
    const body = (
        <>
            <div className="text-xs text-muted truncate">{label}</div>
            <div data-testid="tile-value" className={`text-2xl font-semibold tabular-nums truncate ${color}`} title={title}>{value}</div>
            {hint !== undefined && <div className="text-[11px] text-subtle truncate">{hint}</div>}
        </>
    );
    const cls = `${CARD_CLASS} p-3 min-w-0 block`;
    return to
        ? <Link to={to} data-testid={testId} className={`${cls} hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}>{body}</Link>
        : <div data-testid={testId} className={cls}>{body}</div>;
}
