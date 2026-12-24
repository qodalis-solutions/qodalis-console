import { useId } from 'react';
import { Select } from '../../components/Select';
import { useKitText } from '../../i18n/text';
import { useFormErrorText } from '../FormField';
import type { FormError } from '../rules';
import { BUTTON_CLASS, INPUT_CLASS } from '../styles';
import { MAX_PARAMETERS, PARAMETER_TYPES, emptyParameter, validateParameters, type ParameterDef, type ParameterType } from './parameters';

const jsonText = (v: unknown) => (v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v, null, 2));

function Labelled({ id, label, error, children }: { id: string; label: string; error?: string | null; children: React.ReactNode }) {
  return (
    <div className="text-xs space-y-1 min-w-0">
      <label htmlFor={id} className="block text-muted">{label}</label>
      {children}
      {error ? <p role="alert" className="text-error break-words">{error}</p> : null}
    </div>
  );
}

function DefaultControl({ id, label, param, disabled, onChange }: { id: string; label: string; param: ParameterDef; disabled: boolean; onChange: (value: unknown) => void }) {
  switch (param.type) {
    case 'boolean':
      return <input id={id} type="checkbox" className="h-4 w-4 accent-primary" checked={param.default === true} disabled={disabled} onChange={e => onChange(e.target.checked ? true : undefined)} />;
    case 'number':
      return <input id={id} type="number" step="any" className={INPUT_CLASS} disabled={disabled} value={typeof param.default === 'number' ? param.default : ''} onChange={e => onChange(e.target.value === '' ? undefined : Number(e.target.value))} />;
    case 'select': {
      const options = (param.options ?? []).filter(Boolean).map(o => ({ value: o, label: o }));
      return (
        <Select<string> id={id} label={label} size="md" width="full" disabled={disabled} options={options}
          value={typeof param.default === 'string' && (param.options ?? []).includes(param.default) ? param.default : null}
          onChange={v => onChange(v)} onClear={() => onChange(undefined)} />
      );
    }
    case 'json':
      return <textarea id={id} rows={2} spellCheck={false} className={`${INPUT_CLASS} font-mono`} disabled={disabled} value={jsonText(param.default)} onChange={e => {
        const text = e.target.value;
        let out: unknown = text === '' ? undefined : text;
        if (text.trim() !== '') { try { out = JSON.parse(text); } catch { /* kept as typed */ } }
        onChange(out);
      }} />;
    case 'text':
      return <textarea id={id} rows={2} className={INPUT_CLASS} disabled={disabled} value={typeof param.default === 'string' ? param.default : ''} onChange={e => onChange(e.target.value || undefined)} />;
    default:
      return <input id={id} type="text" autoComplete="off" className={INPUT_CLASS} disabled={disabled} value={typeof param.default === 'string' ? param.default : ''} onChange={e => onChange(e.target.value || undefined)} />;
  }
}

/**
 * Edits an ordered list of parameters (spec section 7b): add, remove, move up and down (buttons, so it works without a
 * mouse), and per item a name, title, type, required, a default of the type's kind, the options of a `select` and a
 * description. Controlled: the list may hold half-typed items (an empty name, no option yet); check it with
 * `validateParameters` and store `cleanParameters(list)`.
 */
export function ParameterListEditor({ value, onChange, disabled = false, issues = {} }: {
  value: ParameterDef[];
  onChange: (next: ParameterDef[]) => void;
  disabled?: boolean;
  /** Problems the server found, by `<index>.<property>` (shown when the list itself finds none). */
  issues?: Record<string, FormError>;
}) {
  const { t } = useKitText();
  const errorText = useFormErrorText();
  const base = useId();
  const errors = validateParameters(value);
  const patch = (i: number, p: Partial<ParameterDef>) => onChange(value.map((row, j) => (j === i ? { ...row, ...p } : row)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...value];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange(next);
  };
  const problem = (i: number, key: string) => {
    const e = errors[`${i}.${key}`] ?? issues[`${i}.${key}`];
    return e ? errorText(e) : null;
  };
  const typeOptions = PARAMETER_TYPES.map(v => ({ value: v, label: t(`paramType${v.charAt(0).toUpperCase()}${v.slice(1)}` as 'paramTypeString') }));

  return (
    <div className="space-y-3">
      {errors.list && <p role="alert" className="text-xs text-error">{errorText(errors.list)}</p>}
      {value.length === 0 && <p className="text-xs text-muted">{t('paramNone')}</p>}
      {value.map((row, i) => {
        const id = (name: string) => `${base}-${i}-${name}`;
        const n = i + 1;
        return (
          <div key={i} role="group" aria-label={t('paramItem', { n })} className="rounded-lg border border-border/75 bg-control/40 p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-heading">{t('paramItem', { n })}</span>
              <div className="flex gap-1">
                <button type="button" className={BUTTON_CLASS} disabled={disabled || i === 0} aria-label={t('paramUp', { n })} onClick={() => move(i, -1)}>↑</button>
                <button type="button" className={BUTTON_CLASS} disabled={disabled || i === value.length - 1} aria-label={t('paramDown', { n })} onClick={() => move(i, 1)}>↓</button>
                <button type="button" className={`${BUTTON_CLASS} text-error`} disabled={disabled} aria-label={t('paramRemove', { n })} onClick={() => onChange(value.filter((_, j) => j !== i))}>×</button>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Labelled id={id('name')} label={t('paramName')} error={problem(i, 'name')}>
                <input id={id('name')} type="text" autoComplete="off" spellCheck={false} className={`${INPUT_CLASS} font-mono`} disabled={disabled} aria-invalid={!!problem(i, 'name')} value={row.name} onChange={e => patch(i, { name: e.target.value })} />
              </Labelled>
              <Labelled id={id('title')} label={t('paramTitle')} error={problem(i, 'title')}>
                <input id={id('title')} type="text" autoComplete="off" className={INPUT_CLASS} disabled={disabled} value={row.title ?? ''} onChange={e => patch(i, { title: e.target.value })} />
              </Labelled>
              <Labelled id={id('type')} label={t('paramType')}>
                <Select<string> id={id('type')} label={t('paramType')} size="md" width="full" disabled={disabled} options={typeOptions} value={row.type}
                  onChange={v => patch(i, { type: v as ParameterType, default: undefined })} />
              </Labelled>
              <div className="text-xs flex items-end pb-2">
                <label className="flex items-center gap-2 text-muted">
                  <input type="checkbox" className="h-4 w-4 accent-primary" disabled={disabled} checked={row.required === true} onChange={e => patch(i, { required: e.target.checked })} />
                  {t('paramRequired')}
                </label>
              </div>
            </div>
            {row.type === 'select' && (
              <div className="space-y-2" role="group" aria-label={t('paramOptions')}>
                <div className="text-xs text-muted">{t('paramOptions')}</div>
                {(row.options ?? []).map((option, k) => (
                  <div key={k} className="flex items-center gap-2">
                    <input type="text" aria-label={t('paramOption', { n: k + 1 })} autoComplete="off" className={INPUT_CLASS} disabled={disabled} value={option}
                      onChange={e => patch(i, { options: (row.options ?? []).map((o, j) => (j === k ? e.target.value : o)) })} />
                    <button type="button" className={BUTTON_CLASS} disabled={disabled} aria-label={t('paramOptionRemove', { n: k + 1 })}
                      onClick={() => patch(i, { options: (row.options ?? []).filter((_, j) => j !== k), default: row.default === option ? undefined : row.default })}>×</button>
                  </div>
                ))}
                <button type="button" className={BUTTON_CLASS} disabled={disabled} onClick={() => patch(i, { options: [...(row.options ?? []), ''] })}>{t('paramOptionAdd')}</button>
                {problem(i, 'options') && <p role="alert" className="text-xs text-error">{problem(i, 'options')}</p>}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Labelled id={id('default')} label={t('paramDefault')} error={problem(i, 'default')}>
                <DefaultControl id={id('default')} label={t('paramDefault')} param={row} disabled={disabled} onChange={d => patch(i, { default: d })} />
              </Labelled>
              <Labelled id={id('description')} label={t('paramDescription')}>
                <input id={id('description')} type="text" autoComplete="off" className={INPUT_CLASS} disabled={disabled} value={row.description ?? ''} onChange={e => patch(i, { description: e.target.value })} />
              </Labelled>
            </div>
          </div>
        );
      })}
      <button type="button" className={BUTTON_CLASS} disabled={disabled || value.length >= MAX_PARAMETERS} onClick={() => onChange([...value, emptyParameter()])}>{t('paramAdd')}</button>
    </div>
  );
}
