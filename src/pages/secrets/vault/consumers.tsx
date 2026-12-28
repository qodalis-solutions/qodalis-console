import { Link } from 'react-router';
import { useI18n } from '../../../i18n';

export type ConsumerKind = 'plugin' | 'setting' | 'connection' | 'flow';
export interface Consumer { kind: ConsumerKind | 'other'; id: string }

/** `plugin:<id>`, `connection:<name>`, `setting:<provider>/<section>/<key>`, `flow:<id>` (spec 1b.5); anything else is kept as it is. */
export function parseConsumer(consumer: string): Consumer {
  const at = consumer.indexOf(':');
  const kind = at > 0 ? consumer.slice(0, at) : '';
  if (kind === 'plugin' || kind === 'setting' || kind === 'connection' || kind === 'flow') return { kind, id: consumer.slice(at + 1) };
  return { kind: 'other', id: consumer };
}

const enc = encodeURIComponent;

/** Where the thing lives in the Console. */
export function consumerPath({ kind, id }: Consumer): string | undefined {
  switch (kind) {
    case 'plugin': return `/plugins/${enc(id)}`;
    case 'setting': return `/system/config?provider=${enc(id.split('/')[0] ?? id)}`;
    case 'connection': return `/system/connections?q=${enc(id)}`;
    case 'flow': return `/x/flows?q=${enc(id)}`;
    default: return undefined;
  }
}

/** A consumer in words ("Plugin mail", "Setting mail / smtp / password") linking to where it lives. */
export function ConsumerLink({ consumer }: { consumer: Consumer }) {
  const { t } = useI18n();
  const name = consumer.kind === 'setting' ? consumer.id.split('/').join(' / ') : consumer.id;
  const text = consumer.kind === 'other' ? consumer.id : t(`vaultAdmin.consumer_${consumer.kind}`, { name });
  const path = consumerPath(consumer);
  return path
    ? <Link to={path} className="text-accent hover:underline break-all rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">{text}</Link>
    : <span className="break-all">{text}</span>;
}
