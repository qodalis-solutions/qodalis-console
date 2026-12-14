import { useState } from 'react';
import { Badge, ErrorState, Spinner, SubmitButton, errorText, required, useForm } from '@qodalis/console-kit';
import { execCommand, type ExecResult } from './api';
import { useApi, useDocker } from './DockerContext';
import { splitCommand } from './format';
import { useI18n } from './i18n';
import { INPUT, PRIMARY_BUTTON } from './ui';

/** A one-off command in the container (`POST /exec/:id`): stdout and stderr, the exit code. Needs `docker:exec`. */
export default function RunCommand({ id, running }: { id: string; running: boolean }) {
  const { t } = useI18n();
  const api = useApi();
  const { host } = useDocker();
  const form = useForm({ initial: { command: '', user: '', workdir: '' }, rules: { command: required() } });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ExecResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The request runs outside the form's own save (which would swap the button for "Saving"): the button shows the spinner
  const run = async ({ command, user, workdir }: { command: string; user: string; workdir: string }) => {
    const argv = splitCommand(command);
    if (argv.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await execCommand(api, id, { command: argv, ...(user.trim() ? { user: user.trim() } : {}), ...(workdir.trim() ? { workdir: workdir.trim() } : {}) }, host));
    } catch (err) {
      setResult(null);
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {!running && <p className="text-sm text-warning">{t('docker.run.notRunning')}</p>}
      <form id={form.formId} onSubmit={form.handleSubmit(values => void run(values))} noValidate className="space-y-2">
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            {...form.field('command')}
            aria-label={t('docker.run.command')}
            placeholder={t('docker.run.placeholder')}
            className={`${INPUT} font-mono sm:flex-1`}
            autoComplete="off"
            spellCheck={false}
          />
          <SubmitButton form={form} labels={{ command: t('docker.run.command') }} className={PRIMARY_BUTTON} disabled={busy || !running}>
            {busy ? <Spinner /> : t('docker.run.run')}
          </SubmitButton>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input {...form.field('user')} aria-label={t('docker.run.user')} placeholder={t('docker.run.user')} className={`${INPUT} sm:max-w-[12rem]`} />
          <input {...form.field('workdir')} aria-label={t('docker.run.workdir')} placeholder={t('docker.run.workdir')} className={`${INPUT} sm:max-w-xs`} />
        </div>
      </form>
      <p className="text-[11px] text-subtle">{t('docker.run.hint')}</p>
      {error && <ErrorState compact title={t('docker.run.failed')} error={error} />}
      {result && (
        <div className="space-y-2" aria-live="polite">
          <div className="flex items-center gap-2 text-xs text-muted">
            {t('docker.run.exitCode')} <Badge variant={result.exitCode === 0 ? 'success' : 'error'}>{result.exitCode}</Badge>
            {result.truncated && <span className="text-warning">{t('docker.run.truncated')}</span>}
          </div>
          {result.stdout && <pre aria-label="stdout" className="font-mono text-xs bg-control/50 border border-border rounded-lg p-3 overflow-auto max-h-80 whitespace-pre-wrap break-all">{result.stdout}</pre>}
          {result.stderr && <pre aria-label="stderr" className="font-mono text-xs text-warning bg-warning/[0.06] border border-warning/30 rounded-lg p-3 overflow-auto max-h-60 whitespace-pre-wrap break-all">{result.stderr}</pre>}
          {!result.stdout && !result.stderr && <p className="text-sm text-subtle">{t('docker.run.noOutput')}</p>}
        </div>
      )}
    </div>
  );
}
