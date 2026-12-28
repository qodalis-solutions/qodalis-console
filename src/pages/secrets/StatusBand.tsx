import { useState, type ReactNode } from 'react';
import { migrateSecrets, rekeySecrets } from '@qodalis/console-kit';
import type { SecretsStatus } from '@qodalis/console-kit';
import { consoleKitApi } from '../../api/kitApi';
import { serverMessage } from '../../api/auth';
import { useI18n } from '../../i18n';

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
type Notice = { kind: 'status' | 'alert'; text: ReactNode };

export function Band({ tone, children }: { tone: 'info' | 'warning' | 'error'; children: ReactNode }) {
  const style = { info: 'border-info/30 bg-info/[0.06] text-info', warning: 'border-warning/40 bg-warning/10 text-warning', error: 'border-error/40 bg-error/10 text-error' }[tone];
  return <div role={tone === 'error' ? 'alert' : 'status'} data-tone={tone} className={`rounded-lg border px-3 py-2 text-xs space-y-2 ${style}`}>{children}</div>;
}

/**
 * Where the master key comes from (a warning for a generated one, an error when the server cannot write), the secrets
 * that cannot be read, the settings that still hold their secret as plain text (Move into the vault) and the secrets under a
 * previous key (Re-wrap): the last two for `secrets:admin`.
 */
export function StatusBand({ status, unreadableKids, canAdmin, onChanged, showPlainText = true }: { status: SecretsStatus; unreadableKids: string[]; canAdmin: boolean; onChanged: () => void; showPlainText?: boolean }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<'move' | 'rekey' | null>(null);
  const [result, setResult] = useState<Notice | null>(null);

  const run = async (kind: 'move' | 'rekey') => {
    setBusy(kind);
    setResult(null);
    try {
      if (kind === 'move') {
        const { moved, failed } = await migrateSecrets(consoleKitApi);
        setResult({ kind: failed > 0 ? 'alert' : 'status', text: [t('secrets.moved', { count: moved }), failed > 0 ? t('secrets.moveFailed', { count: failed }) : ''].filter(Boolean).join(' ') });
      } else {
        const { rewrapped, unreadable } = await rekeySecrets(consoleKitApi);
        setResult({ kind: unreadable > 0 ? 'alert' : 'status', text: [t('secrets.rewrapped', { count: rewrapped }), unreadable > 0 ? t('secrets.rewrapUnreadable', { count: unreadable }) : ''].filter(Boolean).join(' ') });
      }
    } catch (err) {
      setResult({ kind: 'alert', text: t('secrets.actionFailed', { message: serverMessage(err) }) });
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  const plainList = Array.isArray(status.plainTextSettings) ? status.plainTextSettings : [];
  const plainCount = Array.isArray(status.plainTextSettings) ? status.plainTextSettings.length : (status.plainTextSettings ?? 0);
  const rekey = typeof status.needsRekey === 'number' ? status.needsRekey : status.needsRekey ? 1 : 0;
  const key = status.keySource === 'none'
    ? (status.writable ? <Band tone="info"><p>{t('secrets.keyNone')}</p></Band> : <Band tone="error"><p>{t('secrets.keyMissing')}</p></Band>)
    : status.keySource === 'generated' ? <Band tone="warning"><p>{t('secrets.keyGenerated')}</p></Band>
    : <p className="text-xs text-subtle">{t(status.keySource === 'env' ? 'secrets.keyEnv' : status.keySource === 'file' ? 'secrets.keyFile' : 'secrets.keyCode')}{status.kid ? ` (${status.kid})` : ''}</p>;

  return (
    <div className="space-y-2">
      {key}
      {status.unreadable > 0 && (
        <Band tone="error">
          <p>{t('secrets.unreadableBand', { count: status.unreadable })}</p>
          {unreadableKids.length > 0 && <p>{t('secrets.unreadableKeys', { kids: unreadableKids.join(', ') })}</p>}
        </Band>
      )}
      {showPlainText && plainCount > 0 && (
        <Band tone="warning">
          <p>{t('secrets.plainText', { count: plainCount })}</p>
          {plainList.length > 0 && <ul className="list-disc pl-5">{plainList.map(s => <li key={`${s.provider}/${s.section}/${s.key}`} className="font-mono">{`${s.provider} / ${s.section} / ${s.key}`}</li>)}</ul>}
          {canAdmin && <button type="button" className={BUTTON} disabled={busy !== null} onClick={() => void run('move')}>{t('secrets.moveToVault')}</button>}
        </Band>
      )}
      {rekey > 0 && (
        <Band tone="warning">
          <p>{typeof status.needsRekey === 'number' ? t('secrets.rekey', { count: rekey }) : t('secrets.rekeyUnknown')}</p>
          {canAdmin && <button type="button" className={BUTTON} disabled={busy !== null} onClick={() => void run('rekey')}>{t('secrets.rewrap')}</button>}
        </Band>
      )}
      {result && <Band tone={result.kind === 'alert' ? 'error' : 'info'}><p>{result.text}</p></Band>}
    </div>
  );
}
