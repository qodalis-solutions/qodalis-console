import { useMemo, useState } from 'react';
import { Badge, ErrorState, Modal, MonoPanel, SchemaForm, applyParameterDefaults, parametersToSchema, useConsole, validateParameterValues, type ParameterDef } from '@qodalis/console-kit';
import { formatSpan } from '../api';
import { useI18n } from '../i18n';
import { JOB_STATUSES } from '../messages';
import { outcomeOf, type Outcome } from '../jobInsights';
import { testDefinition, errorMessage } from './api';
import type { TestRunResult } from './types';

const VARIANT: Record<Outcome, 'success' | 'error' | 'neutral' | 'info'> = { succeeded: 'success', failed: 'error', cancelled: 'neutral', running: 'info' };
const BUTTON = 'px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed';
const PRIMARY = 'px-3 py-1.5 text-xs font-medium bg-primary hover:bg-primary-hover text-on-primary rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed';

/**
 * "Test run" of a runtime job: runs it now, outside its schedule (`POST /definitions/{id}/test`, side effects included),
 * with a spinner while it runs, then its status, how long it took and the run's log.
 */
export default function TestRunDialog({ job, onClose, onDone }: { job: { id: string; name: string; params?: ParameterDef[] | null }; onClose: () => void; onDone?: () => void }) {
  const { t, formatNumber } = useI18n();
  const { notify } = useConsole();
  const [state, setState] = useState<{ phase: 'ready' } | { phase: 'running' } | { phase: 'done'; result: TestRunResult } | { phase: 'failed'; error: unknown }>({ phase: 'ready' });

  const params = job.params ?? [];
  const schema = useMemo(() => parametersToSchema(params), [params]);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const problems = useMemo(() => validateParameterValues(params, values), [params, values]);

  const run = async () => {
    setState({ phase: 'running' });
    try {
      const result = await testDefinition(job.id, params.length > 0 ? applyParameterDefaults(params, values) : undefined);
      setState({ phase: 'done', result });
      onDone?.();
    } catch (err) {
      setState({ phase: 'failed', error: err });
      notify(errorMessage(err), 'error');
    }
  };

  const running = state.phase === 'running';
  return (
    <Modal
      open
      onClose={running ? () => {} : onClose}
      closeOnEscape={!running}
      closeOnBackdrop={!running}
      title={t('definitions.test.title', { name: job.name })}
      size="lg"
      actions={
        <>
          <button type="button" className={BUTTON} disabled={running} onClick={onClose}>{t('definitions.close')}</button>
          {state.phase !== 'running' && <button type="button" className={PRIMARY} disabled={Object.keys(problems).length > 0} onClick={() => void run()}>{state.phase === 'ready' ? t('definitions.test.run') : t('definitions.test.again')}</button>}
        </>
      }
    >
      {state.phase === 'ready' && <p className="text-xs text-muted">{t('definitions.test.hint')}</p>}
      {state.phase === 'ready' && params.length > 0 && <div className="mt-3"><SchemaForm schema={schema} value={applyParameterDefaults(params, values)} errors={problems} onChange={setValues} /></div>}
      {state.phase === 'running' && (
        <div role="status" className="flex items-center gap-2 text-sm text-muted">
          <span aria-hidden className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-border border-t-primary" />
          {t('definitions.test.running')}
        </div>
      )}
      {state.phase === 'failed' && <ErrorState title={t('definitions.test.failed')} error={state.error} />}
      {state.phase === 'done' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <Badge variant={VARIANT[outcomeOf(state.result.status)]} dot>{(JOB_STATUSES as readonly string[]).includes(state.result.status) ? t(`jobs.status_${state.result.status}` as never) : state.result.status}</Badge>
            {typeof state.result.duration === 'number' && <span className="text-muted">{t('definitions.test.duration', { duration: formatSpan(state.result.duration) ?? `${formatNumber(state.result.duration)} ms` })}</span>}
          </div>
          {state.result.error && <p role="alert" className="text-xs text-error break-words">{state.result.error}</p>}
          <MonoPanel
            title={t('definitions.test.log')}
            lines={(state.result.logs ?? []).map(l => `${l.timestamp ? `${l.timestamp} ` : ''}[${l.level}] ${l.message}`)}
            maxLines={500}
          />
          {(state.result.logs ?? []).length === 0 && <p className="text-xs text-muted">{t('definitions.test.noLog')}</p>}
        </div>
      )}
    </Modal>
  );
}
