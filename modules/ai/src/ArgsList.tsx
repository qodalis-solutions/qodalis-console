/** A string this long, or with a line break, goes into a block of its own instead of a line. */
const LONG_TEXT = 120;

const isLong = (value: string) => value.length > LONG_TEXT || value.includes('\n');
const BLOCK = 'mt-1 max-h-40 overflow-auto rounded bg-control p-2 font-mono text-xs';

/**
 * The arguments of a call as a list: a name and its value on a line for short text, numbers and switches, and a block under
 * the name for long text and for anything with structure (pretty-printed JSON, scrolling past 10 rem). Nothing for none.
 */
export default function ArgsList({ args }: { args: unknown }) {
  const entries = args && typeof args === 'object' && !Array.isArray(args) ? Object.entries(args as Record<string, unknown>) : [];
  if (entries.length === 0) return null;
  return (
    <dl className="space-y-1 text-xs">
      {entries.map(([name, value]) => {
        const structured = value !== null && typeof value === 'object';
        const block = structured || (typeof value === 'string' && isLong(value));
        return (
          <div key={name} className={block ? '' : 'flex gap-3'}>
            <dt className="shrink-0 text-muted">{name}</dt>
            <dd className="min-w-0 text-text">
              {block ? (
                <pre className={`${BLOCK} ${structured ? '' : 'whitespace-pre-wrap break-words'}`}>{structured ? JSON.stringify(value, null, 2) : (value as string)}</pre>
              ) : (
                <span className="break-all font-mono">{typeof value === 'string' ? value : JSON.stringify(value)}</span>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
