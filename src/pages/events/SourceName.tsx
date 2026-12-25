import { shortSource } from './sourceNames';

/** An event source, shortened for an official plugin (the full name is the tooltip); unknown names as they are. `paren`: in parentheses. */
export default function SourceName({ name, className, paren }: { name: string | undefined; className?: string; paren?: boolean }) {
  const short = shortSource(name) || '—';
  return <span className={className} title={shortSource(name) !== name ? name : undefined}>{paren ? `(${short})` : short}</span>;
}
