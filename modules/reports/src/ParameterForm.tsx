import { useId } from 'react';
import { MultiSelect, Select } from '@qodalis/console-kit';
import { DATE_RANGE_PRESETS, type ReportParameter } from './api';
import { useI18n, type MessageKey } from './i18n';
import { staticOptions, type ParamProblem, type ParamValue, type ParamValues, type RangeValue } from './reportsView';
import { Field, INPUT } from './ui';

export const CUSTOM_RANGE = '__custom';

interface Props {
  parameters: ReportParameter[];
  values: ParamValues;
  onChange: (values: ParamValues) => void;
  problems?: Record<string, { code: ParamProblem; bound?: number }>;
  /** Options of parameters whose options come from a dataset (read from the first run). */
  loadedOptions?: Record<string, { value: string; label: string }[]>;
  disabled?: boolean;
}

/** The inputs of a report's parameters, one per type; `onChange` gets all the values with the edited one replaced. */
export default function ParameterForm({ parameters, values, onChange, problems = {}, loadedOptions = {}, disabled = false }: Props) {
  const { t } = useI18n();
  const base = useId();
  const set = (key: string, value: ParamValue) => onChange({ ...values, [key]: value });
  const problemText = (key: string) => {
    const problem = problems[key];
    return problem ? t(`reports.param.problem.${problem.code}` as MessageKey, { bound: problem.bound ?? '' }) : null;
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {parameters.map(p => {
        const id = `${base}-${p.key}`;
        const error = problemText(p.key);
        const label = p.required ? `${p.label} *` : p.label;
        const value = values[p.key];
        switch (p.type) {
          case 'boolean':
            return (
              <div key={p.key} className="text-xs flex items-end min-h-[3.25rem]">
                <label className="flex items-center gap-2 text-sm text-text min-h-8">
                  <input id={id} type="checkbox" checked={value === true} disabled={disabled} onChange={e => set(p.key, e.target.checked)} className="h-4 w-4 accent-primary" />
                  {p.label}
                </label>
              </div>
            );
          case 'enum': {
            const options = staticOptions(p).length ? staticOptions(p) : (loadedOptions[p.key] ?? []);
            return (
              <Field key={p.key} id={id} label={label} error={error} hint={p.description}>
                <Select
                  id={id}
                  size="md"
                  width="full"
                  options={options}
                  value={(value as string) || null}
                  onChange={v => set(p.key, v)}
                  onClear={p.required ? undefined : () => set(p.key, '')}
                  placeholder={t('reports.param.choose')}
                  disabled={disabled}
                />
              </Field>
            );
          }
          case 'multiEnum': {
            const options = staticOptions(p).length ? staticOptions(p) : (loadedOptions[p.key] ?? []);
            return (
              <Field key={p.key} id={id} label={label} error={error} hint={p.description}>
                <MultiSelect id={id} size="md" width="full" options={options} value={value as string[]} onChange={v => set(p.key, v)} clearable placeholder={t('reports.param.chooseMany')} disabled={disabled} maxChips={3} />
              </Field>
            );
          }
          case 'dateRange': {
            const range = value as RangeValue;
            const selected = range.preset || CUSTOM_RANGE;
            return (
              <Field key={p.key} id={id} label={label} error={error} hint={p.description} className="sm:col-span-2 lg:col-span-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    id={id}
                    size="md"
                    width="auto"
                    options={[...DATE_RANGE_PRESETS.map(preset => ({ value: preset as string, label: t(`reports.preset.${preset}` as MessageKey) })), { value: CUSTOM_RANGE, label: t('reports.preset.custom') }]}
                    value={selected}
                    onChange={v => set(p.key, v === CUSTOM_RANGE ? { ...range, preset: '' } : { ...range, preset: v })}
                    disabled={disabled}
                  />
                  {!range.preset && (
                    <>
                      <input type="date" aria-label={`${p.label}: ${t('reports.param.from')}`} value={range.from} disabled={disabled} onChange={e => set(p.key, { ...range, from: e.target.value })} className={`${INPUT} w-auto`} />
                      <span className="text-subtle" aria-hidden>→</span>
                      <input type="date" aria-label={`${p.label}: ${t('reports.param.to')}`} title={t('reports.param.toHint')} value={range.to} disabled={disabled} onChange={e => set(p.key, { ...range, to: e.target.value })} className={`${INPUT} w-auto`} />
                    </>
                  )}
                </div>
              </Field>
            );
          }
          case 'date':
          case 'datetime':
            return (
              <Field key={p.key} id={id} label={label} error={error} hint={p.description}>
                <input id={id} type={p.type === 'date' ? 'date' : 'datetime-local'} value={value as string} disabled={disabled} onChange={e => set(p.key, e.target.value)} aria-invalid={!!error} className={INPUT} />
              </Field>
            );
          case 'number':
          case 'integer':
            return (
              <Field key={p.key} id={id} label={label} error={error} hint={p.description}>
                <input id={id} type="number" inputMode="decimal" step={p.type === 'integer' ? 1 : 'any'} min={p.min} max={p.max} value={value as string} disabled={disabled} onChange={e => set(p.key, e.target.value)} aria-invalid={!!error} className={INPUT} />
              </Field>
            );
          default:
            return (
              <Field key={p.key} id={id} label={label} error={error} hint={p.description}>
                <input id={id} type="text" value={value as string} disabled={disabled} onChange={e => set(p.key, e.target.value)} aria-invalid={!!error} className={INPUT} />
              </Field>
            );
        }
      })}
    </div>
  );
}
