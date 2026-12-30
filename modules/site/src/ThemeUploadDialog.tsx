import { useRef, useState } from 'react';
import { Modal, Spinner, useConsole } from '@qodalis/console-kit';
import { useErrorText } from './errors';
import { useI18n } from './i18n';
import { Icon } from './icons';
import { checkTheme, uploadTheme, type ThemeCheck, type ThemeItem } from './themesApi';
import { canInstall, installNeeds } from './themesView';
import { useFileDrop } from './useFileDrop';
import { BUTTON, PRIMARY_BUTTON } from './ui';

/**
 * "Upload a theme": drop or choose a .zip, the server checks it first (nothing is installed), the findings are listed with the file they are in; replacing an installed theme and
 * installing an older version than the installed one each need their own tick before Install.
 */
export default function ThemeUploadDialog({ onClose, onInstalled }: { onClose: () => void; onInstalled: (theme: ThemeItem) => void }) {
  const { t } = useI18n();
  const { fetch } = useConsole();
  const errorText = useErrorText();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<ThemeCheck | null>(null);
  const [state, setState] = useState<'idle' | 'checking' | 'installing'>('idle');
  const [problem, setProblem] = useState('');
  const [confirmed, setConfirmed] = useState({ replace: false, downgrade: false });

  const pick = async (files: File[]) => {
    const next = files[0];
    if (!next) return;
    setProblem('');
    setCheck(null);
    setConfirmed({ replace: false, downgrade: false });
    if (!/\.zip$/i.test(next.name)) {
      setFile(null);
      setProblem(t('site.themes.upload.notZip'));
      return;
    }
    setFile(next);
    setState('checking');
    try {
      setCheck(await checkTheme(fetch, next));
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setState('idle');
    }
  };
  const { over, zone } = useFileDrop(files => void pick(files));
  const needs = installNeeds(check);

  const install = async () => {
    if (!file || !canInstall(check, confirmed)) return;
    setState('installing');
    setProblem('');
    try {
      onInstalled(await uploadTheme(fetch, file, { replace: confirmed.replace, downgrade: confirmed.downgrade }));
    } catch (err) {
      setProblem(`${t('site.themes.upload.failed')}: ${errorText(err)}`);
      setState('idle');
    }
  };

  return (
    <Modal open size="lg" title={t('site.themes.upload.title')} onClose={state === 'installing' ? () => undefined : onClose}
      actions={
        <>
          <button type="button" className={BUTTON} onClick={onClose} disabled={state === 'installing'}>{t('site.themes.upload.cancel')}</button>
          <button type="button" className={PRIMARY_BUTTON} disabled={!canInstall(check, confirmed) || state !== 'idle'} onClick={() => void install()}>{state === 'installing' ? t('site.themes.upload.installing') : t('site.themes.upload.install')}</button>
        </>
      }
    >
      <div className="space-y-4">
        <div
          {...(zone as unknown as Record<string, unknown>)}
          className={`flex flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors ${over ? 'border-primary bg-primary/5' : 'border-border'}`}
        >
          <Icon name="theme" className="h-8 w-8 text-subtle" />
          <p className="text-sm font-medium text-heading">{file ? file.name : t('site.themes.upload.drop')}</p>
          <p className="text-xs text-muted">{t('site.themes.upload.hint')}</p>
          <button type="button" className={BUTTON} onClick={() => input.current?.click()}>{file ? t('site.themes.upload.another') : t('site.themes.upload.choose')}</button>
          <input ref={input} type="file" accept=".zip,application/zip" className="sr-only" tabIndex={-1} aria-label={t('site.themes.upload.choose')} onChange={e => { void pick(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        </div>
        {state === 'checking' && <p role="status" className="flex items-center gap-2 text-sm text-muted"><Spinner />{t('site.themes.upload.checking', { file: file?.name ?? '' })}</p>}
        {problem && <p role="alert" className="rounded-lg bg-error/10 px-3 py-2 text-sm text-error">{problem}</p>}
        {check && (
          <>
            {check.ok && check.manifest ? (
              <p role="status" className="rounded-lg bg-success/10 px-3 py-2 text-sm text-success">{t('site.themes.upload.valid', { name: check.manifest.name, version: check.manifest.version })}</p>
            ) : (
              <Findings title={t('site.themes.upload.invalid')} issues={check.errors} tone="error" />
            )}
            {check.warnings.length > 0 && <Findings title={t('site.themes.upload.warnings')} issues={check.warnings} tone="warning" />}
            {check.ok && check.replaces && (
              <fieldset className="space-y-2 rounded-lg border border-border p-3">
                <p className="text-sm text-text">{t('site.themes.upload.replaces', { version: check.replaces.version, count: check.replaces.usedBy })}</p>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmed.replace} onChange={e => setConfirmed(c => ({ ...c, replace: e.target.checked }))} />{t('site.themes.upload.replace')}</label>
                {needs.downgrade && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmed.downgrade} onChange={e => setConfirmed(c => ({ ...c, downgrade: e.target.checked }))} />{t('site.themes.upload.downgrade')}</label>}
              </fieldset>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function Findings({ title, issues, tone }: { title: string; issues: ThemeCheck['errors']; tone: 'error' | 'warning' }) {
  const { t } = useI18n();
  return (
    <section aria-label={title} className={`space-y-2 rounded-lg border p-3 ${tone === 'error' ? 'border-error/40' : 'border-warning/40'}`}>
      <h3 className={`text-sm font-semibold ${tone === 'error' ? 'text-error' : 'text-warning'}`}>{title}</h3>
      <ul className="space-y-1.5 text-sm">
        {issues.map((issue, i) => (
          <li key={`${issue.path}-${issue.code}-${i}`}>
            <p className="text-text">{issue.message}</p>
            {issue.path && <p className="font-mono text-xs text-muted">{t('site.themes.upload.file', { path: issue.path })}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
