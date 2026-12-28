import { Select, Checkbox } from '@qodalis/console-kit';
import { PARAMETER_TYPES, type ReportOption, type ReportParameter } from './api';
import { useI18n, type MessageKey } from './i18n';
import { DATE_RANGE_PRESETS } from './api';
import { moveItem, PARAMETER_KEY_PATTERN, type DefinitionProblem } from './reportsView';
import { BUTTON, Field, INPUT } from './ui';

const problemFor = (problems: DefinitionProblem[], path: string) => problems.find(p => p.path === path);

/** The parameters of the report: key, label, type, default, limits and the options of enums. */
export default function ParametersEditor({ parameters, onChange, problems, text }: {
  parameters: ReportParameter[];
  onChange: (next: ReportParameter[]) => void;
  problems: DefinitionProblem[];
  text: (p: DefinitionProblem | undefined) => string | null;
}) {
  const { t } = useI18n();
  const set = (i: number, patch: Partial<ReportParameter>) => onChange(parameters.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  const add = () => {
    let n = parameters.length + 1;
    while (parameters.some(p => p.key === `param${n}`)) n++;
    onChange([...parameters, { key: `param${n}`, label: `Parameter ${n}`, type: 'string' }]);
  };

  return (
    <div className="space-y-3">
      {parameters.length === 0 && <p className="text-xs text-subtle">{t('reports.builder.noParameters')}</p>}
      {parameters.map((p, i) => {
        const options = Array.isArray(p.options) ? p.options : [];
        const setOptions = (next: ReportOption[]) => set(i, { options: next });
        return (
          <fieldset key={i} className="border border-border rounded-lg p-3 space-y-3">
            <legend className="px-1 text-xs text-muted">{t('reports.builder.parameterN', { n: i + 1 })}</legend>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field id={`pk-${i}`} label={t('reports.builder.param.key')} error={text(problemFor(problems, `parameters[${i}].key`))}>
                <input id={`pk-${i}`} value={p.key} onChange={e => set(i, { key: e.target.value })} aria-invalid={!PARAMETER_KEY_PATTERN.test(p.key)} className={`${INPUT} font-mono`} />
              </Field>
              <Field id={`pl-${i}`} label={t('reports.builder.param.label')} error={text(problemFor(problems, `parameters[${i}].label`))}>
                <input id={`pl-${i}`} value={p.label} onChange={e => set(i, { label: e.target.value })} className={INPUT} />
              </Field>
              <div className="text-xs space-y-1">
                <span className="block text-muted">{t('reports.builder.param.type')}</span>
                <Select<string>
                  label={t('reports.builder.param.type')}
                  size="md"
                  width="full"
                  value={p.type}
                  onChange={type => set(i, { type: type as ReportParameter['type'], default: undefined, options: type === 'enum' || type === 'multiEnum' ? [{ value: '', label: '' }] : undefined })}
                  options={PARAMETER_TYPES.map(type => ({ value: type, label: t(`reports.param.type.${type}` as MessageKey) }))}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <Checkbox label={t('reports.builder.param.required')} checked={!!p.required} onChange={required => set(i, { required })} />
              {(p.type === 'string' || p.type === 'number' || p.type === 'integer') && (
                <>
                  <Field id={`pmin-${i}`} label={p.type === 'string' ? t('reports.builder.param.minLength') : t('reports.builder.param.min')} error={text(problemFor(problems, `parameters[${i}].min`))}>
                    <input id={`pmin-${i}`} type="number" value={p.min ?? ''} onChange={e => set(i, { min: e.target.value === '' ? undefined : Number(e.target.value) })} className={`${INPUT} w-28`} />
                  </Field>
                  <Field id={`pmax-${i}`} label={p.type === 'string' ? t('reports.builder.param.maxLength') : t('reports.builder.param.max')}>
                    <input id={`pmax-${i}`} type="number" value={p.max ?? ''} onChange={e => set(i, { max: e.target.value === '' ? undefined : Number(e.target.value) })} className={`${INPUT} w-28`} />
                  </Field>
                </>
              )}
              {p.type === 'dateRange' ? (
                <div className="text-xs space-y-1">
                  <span className="block text-muted">{t('reports.builder.param.default')}</span>
                  <Select<string>
                    label={t('reports.builder.param.default')}
                    size="md"
                    width="auto"
                    value={typeof p.default === 'string' ? p.default : null}
                    onChange={d => set(i, { default: d })}
                    onClear={() => set(i, { default: undefined })}
                    placeholder={t('reports.builder.param.noDefault')}
                    options={DATE_RANGE_PRESETS.map(preset => ({ value: preset as string, label: t(`reports.preset.${preset}` as MessageKey) }))}
                  />
                </div>
              ) : p.type === 'boolean' ? (
                <Checkbox label={t('reports.builder.param.defaultOn')} checked={p.default === true} onChange={d => set(i, { default: d })} />
              ) : p.type !== 'multiEnum' ? (
                <Field id={`pd-${i}`} label={t('reports.builder.param.default')}>
                  <input id={`pd-${i}`} value={p.default === undefined || p.default === null ? '' : String(p.default)} onChange={e => set(i, { default: e.target.value === '' ? undefined : p.type === 'number' || p.type === 'integer' ? Number(e.target.value) : e.target.value })} className={INPUT} />
                </Field>
              ) : null}
            </div>
            {(p.type === 'enum' || p.type === 'multiEnum') && (
              <div className="space-y-2">
                <span className="block text-xs text-muted">{t('reports.builder.param.options')}</span>
                {options.map((o, k) => (
                  <div key={k} className="flex items-center gap-2">
                    <input aria-label={`${t('reports.builder.param.optionValue')} ${k + 1}`} placeholder={t('reports.builder.param.optionValue')} value={o.value} onChange={e => setOptions(options.map((x, j) => (j === k ? { ...x, value: e.target.value, label: x.label === x.value ? e.target.value : x.label } : x)))} className={`${INPUT} font-mono`} />
                    <input aria-label={`${t('reports.builder.param.optionLabel')} ${k + 1}`} placeholder={t('reports.builder.param.optionLabel')} value={o.label} onChange={e => setOptions(options.map((x, j) => (j === k ? { ...x, label: e.target.value } : x)))} className={INPUT} />
                    <button type="button" className={BUTTON} aria-label={t('reports.builder.param.removeOption', { n: k + 1 })} onClick={() => setOptions(options.filter((_, j) => j !== k))}>✕</button>
                  </div>
                ))}
                <button type="button" className={BUTTON} onClick={() => setOptions([...options, { value: '', label: '' }])}>{t('reports.builder.param.addOption')}</button>
                {text(problemFor(problems, `parameters[${i}].options`)) && <p role="alert" className="text-xs text-error">{text(problemFor(problems, `parameters[${i}].options`))}</p>}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={BUTTON} disabled={i === 0} onClick={() => onChange(moveItem(parameters, i, i - 1))}>{t('reports.builder.moveUp')}</button>
              <button type="button" className={BUTTON} disabled={i === parameters.length - 1} onClick={() => onChange(moveItem(parameters, i, i + 1))}>{t('reports.builder.moveDown')}</button>
              <button type="button" className={BUTTON} onClick={() => onChange(parameters.filter((_, k) => k !== i))}>{t('reports.builder.remove')}</button>
            </div>
          </fieldset>
        );
      })}
      <button type="button" className={BUTTON} onClick={add}>{t('reports.builder.addParameter')}</button>
    </div>
  );
}
