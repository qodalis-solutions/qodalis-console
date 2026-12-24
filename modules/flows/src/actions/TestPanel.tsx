import { useMemo, useState } from 'react';
import { Badge, SchemaForm, applyParameterDefaults, parametersToSchema, useApi, validateParameterValues, type ParameterDef } from '@qodalis/console-kit';
import { errorMessage, testAction } from '../api';
import { useI18n } from '../i18n';
import type { ActionTestResult } from '../types';
import { PRIMARY_BUTTON } from '../ui';

const asJson = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v, null, 2));

/**
 * Runs the saved action once (`POST /flows/actions/{id}/test`, as the caller, nothing stored) with a form built from the
 * inputs; shows the status, the duration and the output or the error as JSON. Off while there are unsaved changes: the
 * server tests what is stored.
 */
export default function TestPanel({ actionId, inputs, unsaved, canRun }: { actionId: string | null; inputs: ParameterDef[]; unsaved: boolean; canRun: boolean }) {
  const { t } = useI18n();
  const api = useApi();
  const schema = useMemo(() => parametersToSchema(inputs), [inputs]);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActionTestResult | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // Defaults count as filled in, as the step does when the setting is left out
  const effective = useMemo(() => applyParameterDefaults(inputs, values), [inputs, values]);
  const errors = useMemo(() => validateParameterValues(inputs, values), [inputs, values]);
  const hasInputs = Object.keys(schema.properties ?? {}).length > 0;
  const off = !canRun || !actionId || unsaved || busy || Object.keys(errors).length > 0;

  const run = async () => {
    if (!actionId) return;
    setBusy(true);
    setFailure(null);
    try {
      setResult(await testAction(api, actionId, effective));
    } catch (err) {
      setResult(null);
      setFailure(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-subtle">{t('flows.actions.test.hint')}</p>
      {hasInputs ? <SchemaForm schema={schema} value={effective} errors={errors} onChange={setValues} /> : <p className="text-xs text-muted">{t('flows.actions.test.noInputs')}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={PRIMARY_BUTTON} disabled={off} onClick={() => void run()}>{busy ? t('flows.actions.test.running') : t('flows.actions.test.run')}</button>
        {(!actionId || unsaved) && <span className="text-xs text-subtle">{t('flows.actions.test.saveFirst')}</span>}
      </div>
      {failure && <p role="alert" className="text-xs text-error break-words">{failure}</p>}
      {result && (
        <div className="space-y-2" aria-label={t('flows.actions.test.status')} role="group">
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
            <span>{t('flows.actions.test.status')}: <Badge variant={result.status === 'completed' ? 'success' : 'error'}>{t(result.status === 'completed' ? 'flows.actions.test.completed' : 'flows.actions.test.failed')}</Badge></span>
            {typeof result.durationMs === 'number' && <span>{t('flows.actions.test.duration')}: {t('flows.actions.test.ms', { ms: result.durationMs })}</span>}
          </div>
          {result.status === 'completed'
            ? <pre aria-label={t('flows.actions.test.output')} className="max-h-72 overflow-auto rounded-lg bg-control p-3 text-xs font-mono text-text">{result.output === undefined ? '—' : asJson(result.output)}</pre>
            : <pre aria-label={t('flows.actions.test.error')} className="max-h-72 overflow-auto rounded-lg bg-error/10 p-3 text-xs font-mono text-error">{result.error === undefined ? '—' : asJson(result.error)}</pre>}
        </div>
      )}
    </div>
  );
}
