import type { ReactNode } from 'react';

/**
 * A block of the server's structured output (output v2, `CliOutputBlock`): `type` names it, the rest is its fields. The
 * kit draws the kinds below; any other kind is drawn as its text.
 */
export interface OutputBlock {
    type: string;
    [field: string]: unknown;
}

type Tone = 'success' | 'error' | 'info' | 'warning' | 'danger' | 'tip';

const TONE_BOX: Record<string, string> = {
    success: 'border-success/40 bg-success/10',
    error: 'border-error/40 bg-error/10',
    danger: 'border-error/40 bg-error/10',
    warning: 'border-warning/40 bg-warning/10',
    info: 'border-info/40 bg-info/10',
    tip: 'border-primary/40 bg-primary/10',
};
const TONE_TEXT: Record<string, string> = { success: 'text-success', error: 'text-error', warning: 'text-warning', info: 'text-info' };

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map((v) => cell(v)) : []);

/** A table cell or key-value value as text. */
function cell(value: unknown): string {
    if (value === null || value === undefined) return '';
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map(cell).join(', ');
    if (typeof value === 'object') {
        const link = value as { text?: unknown };
        return typeof link.text === 'string' ? link.text : JSON.stringify(value);
    }
    return String(value);
}

/** The text of a kind this component does not draw. */
function fallbackText(block: OutputBlock): string {
    for (const field of ['value', 'text', 'label', 'title']) if (typeof block[field] === 'string') return block[field] as string;
    if (Array.isArray(block.items)) return block.items.map((item) => (typeof item === 'string' ? item : cell(item))).join('\n');
    return '';
}

function Titled({ title, children }: { title?: string; children: ReactNode }) {
    return (
        <figure className="overflow-hidden rounded-lg border border-border bg-control/40">
            {title && <figcaption className="border-b border-border px-3 py-1 text-xs text-muted">{title}</figcaption>}
            {children}
        </figure>
    );
}

function Diff({ block }: { block: OutputBlock }) {
    const lines = str(block.value).split('\n');
    return (
        <Titled title={str(block.title) || undefined}>
            <pre className="overflow-x-auto py-2 font-mono text-xs leading-relaxed" data-testid="diff-block">
                {lines.map((line, i) => {
                    const kind = line.startsWith('@@') ? 'hunk' : line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : 'context';
                    const style = { added: 'bg-success/15 text-success', removed: 'bg-error/15 text-error', hunk: 'text-info', context: 'text-text' }[kind];
                    return (
                        <div key={i} data-diff={kind} className={`whitespace-pre px-3 ${style}`}>
                            {line || ' '}
                        </div>
                    );
                })}
            </pre>
        </Titled>
    );
}

function Block({ block }: { block: OutputBlock }) {
    switch (block.type) {
        case 'text': {
            const tone = str(block.style);
            return <p className={`whitespace-pre-wrap break-words text-sm ${TONE_TEXT[tone] ?? 'text-text'}`}>{str(block.value)}</p>;
        }
        case 'table': {
            const headers = strings(block.headers);
            const rows = Array.isArray(block.rows) ? (block.rows as unknown[][]) : [];
            return (
                <div className="max-w-full overflow-x-auto rounded-lg border border-border">
                    <table className="w-full border-collapse text-left text-xs">
                        <thead className="bg-control/60 text-muted">
                            <tr>
                                {headers.map((h, i) => (
                                    <th key={i} scope="col" className="px-2 py-1 font-medium">
                                        {h}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row, r) => (
                                <tr key={r} className="border-t border-border">
                                    {(Array.isArray(row) ? row : []).map((value, c) => (
                                        <td key={c} className="px-2 py-1 align-top">
                                            {cell(value)}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            );
        }
        case 'key-value': {
            const entries = Array.isArray(block.entries) ? (block.entries as Array<{ key?: unknown; value?: unknown }>) : [];
            return (
                <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
                    {entries.map((entry, i) => (
                        <div key={i} className="contents">
                            <dt className="text-muted">{cell(entry.key)}</dt>
                            <dd className="min-w-0 break-words text-text">{cell(entry.value)}</dd>
                        </div>
                    ))}
                </dl>
            );
        }
        case 'code':
            return (
                <Titled title={str(block.title) || str(block.language) || undefined}>
                    <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-text">
                        <code>{str(block.value)}</code>
                    </pre>
                </Titled>
            );
        case 'diff':
            return <Diff block={block} />;
        case 'callout': {
            const tone = (str(block.tone) || 'info') as Tone;
            return (
                <div role="note" data-tone={tone} className={`rounded-lg border px-3 py-2 text-sm ${TONE_BOX[tone] ?? TONE_BOX.info}`}>
                    {str(block.title) && <div className="mb-0.5 font-semibold text-heading">{str(block.title)}</div>}
                    <div className="whitespace-pre-wrap break-words text-text">{str(block.value)}</div>
                </div>
            );
        }
        default: {
            const text = fallbackText(block);
            return text ? <p className="whitespace-pre-wrap break-words text-sm text-text">{text}</p> : null;
        }
    }
}

/** The structured output of a tool or command as blocks: text, table, key-value, code, diff and callout; other kinds as their text. */
export function OutputBlocks({ blocks }: { blocks: OutputBlock[] }) {
    return (
        <div className="space-y-2" data-testid="output-blocks">
            {blocks.map((block, i) => (
                <Block key={typeof block.id === 'string' ? block.id : i} block={block} />
            ))}
        </div>
    );
}
