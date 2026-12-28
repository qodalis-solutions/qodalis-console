import { useTranslations } from '../i18n/translations';
import messages from './messages';
import { testHint, type TestHint } from './testHints';

export interface TestOutcome {
  ok: boolean;
  /** Only the host was checked (no tester for the type). */
  reachable?: boolean;
  message: string;
  serverVersion?: string;
  latencyMs?: number;
}

const HINT_KEYS: Record<TestHint, 'connections.hintRefused' | 'connections.hintNotFound' | 'connections.hintTimeout' | 'connections.hintAuth'> = {
  refused: 'connections.hintRefused', notFound: 'connections.hintNotFound', timeout: 'connections.hintTimeout', auth: 'connections.hintAuth',
};

/** What a test found: a panel that passed (server version, latency), reached only the host (and what that means), or failed (the server's message and a hint for the common cause). */
export function TestResultPanel({ outcome }: { outcome: TestOutcome }) {
  const { t } = useTranslations(messages);
  const kind = !outcome.ok ? 'failed' : outcome.reachable ? 'reachable' : 'passed';
  const hint = kind === 'failed' ? testHint(outcome.message) : null;
  const details = [outcome.serverVersion ? t('connections.testVersion', { version: outcome.serverVersion }) : '', outcome.latencyMs !== undefined ? t('connections.testLatency', { ms: outcome.latencyMs }) : ''].filter(Boolean);
  const style = kind === 'passed' ? 'border-success/40 bg-success/10 text-success' : kind === 'reachable' ? 'border-warning/40 bg-warning/10 text-warning' : 'border-error/40 bg-error/10 text-error';
  return (
    <div data-testid="test-result" data-outcome={kind} className={`rounded-lg border px-3 py-2 text-xs space-y-1 min-w-0 break-words ${style}`}>
      <p className="font-medium"><span aria-hidden>{kind === 'failed' ? '✗ ' : '✓ '}</span>{outcome.message}</p>
      {details.length > 0 && <p className="text-muted">{details.join(' · ')}</p>}
      {kind === 'reachable' && <p className="text-muted">{t('connections.testReachableMeaning')}</p>}
      {hint && <p data-hint={hint} className="text-muted">{t(HINT_KEYS[hint])}</p>}
    </div>
  );
}
