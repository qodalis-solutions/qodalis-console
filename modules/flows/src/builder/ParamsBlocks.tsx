import { useEffect, useMemo, useState } from 'react';
import { ParameterListEditor, PARAMETER_NAME, SchemaForm, cleanParameters, schemaToParameters, useApi, type JsonSchemaSubset, type ParameterDef, type SchemaFormVariable } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { BUTTON } from '../ui';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The manual trigger's parameters (spec section 7b): the list editor, the friendly alternative to the raw `inputSchema`.
 * `params` and `inputSchema` are never both: a trigger with a raw schema keeps it (a JSON field) with "Convert to
 * parameters" when the schema is simple enough to convert without loss.
 */
export function ManualTriggerParams({ config, readOnly, onChange }: { config: Record<string, unknown>; readOnly: boolean; onChange: (config: Record<string, unknown>) => void }) {
  const { t } = useI18n();
  const raw = isObject(config.inputSchema) && Object.keys(config.inputSchema).length > 0 && !Array.isArray(config.params) ? config.inputSchema : null;
  const converted = useMemo(() => (raw ? schemaToParameters(raw) : null), [raw]);
  const { params: _params, inputSchema: _schema, ...others } = config;
  void _params; void _schema;
  if (raw) {
    const schema: JsonSchemaSubset = { type: 'object', properties: { inputSchema: { type: 'string', format: 'json', title: t('flows.builder.params.rawTitle') } } };
    return (
      <div className="space-y-2">
        <SchemaForm schema={schema} value={{ inputSchema: raw }} disabled={readOnly} onChange={v => onChange({ ...others, ...(v.inputSchema === undefined ? {} : { inputSchema: v.inputSchema }) })} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={BUTTON} disabled={readOnly || !converted} onClick={() => converted && onChange({ ...others, params: converted })}>{t('flows.builder.params.convert')}</button>
          {!converted && <span className="text-[11px] text-subtle">{t('flows.builder.params.cannotConvert')}</span>}
        </div>
      </div>
    );
  }
  const params = (Array.isArray(config.params) ? config.params : []) as ParameterDef[];
  return (
    <div className="space-y-2">
      <p className="text-xs text-subtle">{t('flows.builder.params.hint')}</p>
      <ParameterListEditor value={params} disabled={readOnly} onChange={next => onChange(next.length === 0 ? others : { ...others, params: next })} />
    </div>
  );
}

/** A parameter as a template text, so each value may be `{{ … }}`; a yes or no stays a checkbox. */
function templateSchema(params: ParameterDef[]): JsonSchemaSubset {
  return {
    type: 'object',
    properties: Object.fromEntries(params.filter(p => PARAMETER_NAME.test(p.name)).map(p => [p.name, p.type === 'boolean'
      ? { type: 'boolean', title: p.title || p.name, ...(p.description ? { description: p.description } : {}) }
      : { type: 'string', title: p.title || p.name, ...(p.description ? { description: p.description } : {}), ...(p.default !== undefined && p.default !== null && p.default !== '' ? { default: typeof p.default === 'string' ? p.default : JSON.stringify(p.default) } : {}) }])),
    required: params.filter(p => p.required && p.default === undefined).map(p => p.name),
  };
}

/**
 * The parameters of the job a `jobs.trigger`-like step starts, as a form inside its settings: loaded from the picked job
 * (`GET /jobs/{id}` answers `params`), each value a template text. Without a loadable job (an expression, a missing job,
 * no jobs plugin) the `params` object is edited as JSON.
 */
export function JobParamsField({ job, value, readOnly, variables, onChange }: { job: string; value: unknown; readOnly: boolean; variables: SchemaFormVariable[]; onChange: (value: Record<string, unknown> | undefined) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const literal = job !== '' && !job.includes('{{');
  const [loaded, setLoaded] = useState<{ job: string; params: ParameterDef[] | null } | null>(null);
  useEffect(() => {
    if (!literal) return;
    let live = true;
    api.get<{ params?: ParameterDef[] | null }>(`/api/v1/qcli/jobs/${encodeURIComponent(job)}`, { quiet: true })
      .then(j => live && setLoaded({ job, params: Array.isArray(j?.params) && j.params.length > 0 ? cleanParameters(j.params) : null }))
      .catch(() => live && setLoaded({ job, params: null }));
    return () => { live = false; };
  }, [api, job, literal]);
  const params: ParameterDef[] | null | 'loading' = !literal ? null : loaded?.job === job ? loaded.params : 'loading';

  const current = isObject(value) ? value : {};
  const json: JsonSchemaSubset = useMemo(() => ({ type: 'object', properties: { params: { type: 'string', format: 'json', title: t('flows.builder.params.jobParamsJson'), description: t('flows.builder.params.jobParamsJsonHint') } } }), [t]);
  if (params === 'loading') return null;
  if (!params) {
    if (!isObject(value) && !job) return null;
    return <SchemaForm schema={json} value={{ params: value }} disabled={readOnly} onChange={v => onChange(isObject(v.params) ? v.params : undefined)} />;
  }
  const schema = templateSchema(params);
  return (
    <div className="space-y-2" role="group" aria-label={t('flows.builder.params.jobParams')}>
      <div className="text-xs font-medium text-heading">{t('flows.builder.params.jobParams')}</div>
      <SchemaForm
        schema={schema}
        value={current}
        disabled={readOnly}
        variables={variables}
        onChange={next => {
          const clean = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== '' && v !== undefined));
          onChange(Object.keys(clean).length === 0 ? undefined : clean);
        }}
      />
    </div>
  );
}
