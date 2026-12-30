import { memo, useState, type ReactNode } from 'react';
import { Select, Switch } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import { INPUT, TEXTAREA } from '../ui';
import MediaPicker from '../pickers/MediaPicker';
import LinkPicker from '../pickers/LinkPicker';
import FormPicker from '../pickers/FormPicker';
import type { LinkValue } from '../api';
import ListField from './ListField';
import { codePointLength, defaultFor, localErrors, maxLengthOf, type AnyField } from './fieldValue';

export interface FieldControlProps {
  siteId: string;
  /** DOM id prefix of the form. */
  idBase: string;
  /** The settings path ('title', 'items[1].title'). */
  path: string;
  /** The translation path of the field: '<type>.<name>' (a list row's field: '<type>.<list>.<name>'). */
  labelPath: string;
  field: AnyField;
  value: unknown;
  /** The validation message of this path. */
  error?: string;
  /** All validation messages (lists only: their rows' errors). */
  errors?: ReadonlyMap<string, string>;
  onChange: (name: string, value: unknown) => void;
  disabled?: boolean;
}

const nothing = (v: string) => (v === '' ? undefined : v);

function NumberInput({ id, value, field, onValue, disabled, aria }: { id: string; value: unknown; field: AnyField; onValue: (n: number | undefined) => void; disabled?: boolean; aria: Record<string, unknown> }) {
  const current = typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  const parse = (s: string) => {
    if (s.trim() === '') return undefined;
    const n = Number(s);
    return Number.isFinite(n) ? n : undefined;
  };
  const [draft, setDraft] = useState(current === undefined ? '' : String(current));
  const [seen, setSeen] = useState(current);
  if (seen !== current) {
    setSeen(current);
    if (parse(draft) !== current) setDraft(current === undefined ? '' : String(current));
  }
  return (
    <input
      {...aria}
      id={id}
      type="number"
      inputMode="decimal"
      className={INPUT}
      min={field.min}
      max={field.max}
      step={field.type === 'number' ? 'any' : undefined}
      value={draft}
      disabled={disabled}
      onChange={e => {
        setDraft(e.target.value);
        onValue(parse(e.target.value));
      }}
    />
  );
}

function FieldControl({ siteId, idBase, path, labelPath, field, value, error, errors, onChange, disabled }: FieldControlProps) {
  const { t, fieldLabel, optionLabel } = useI18n();
  const [touched, setTouched] = useState(false);
  const id = `${idBase}-${path}`;
  const label = fieldLabel(labelPath, field.label);
  const max = maxLengthOf(field);
  const text = typeof value === 'string' ? value : '';
  const length = codePointLength(text);

  const local = localErrors(field, value);
  const localText = local && (local.key !== 'form.error.required' || touched) ? (t as (k: string, p?: Record<string, unknown>) => string)(`site.${local.key}`, local.params) : undefined;
  const message = error ?? localText;

  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const isText = field.type === 'string' || field.type === 'text' || field.type === 'markdown' || field.type === 'anchor';
  const hasHint = isText;
  const aria = {
    'aria-invalid': message !== undefined ? true : undefined,
    'aria-describedby': [hasHint ? hintId : undefined, message !== undefined ? errorId : undefined].filter(Boolean).join(' ') || undefined,
    'aria-required': field.required ? true : undefined,
  };
  const set = (v: unknown) => onChange(field.name, v);

  let control: ReactNode;
  let ownLabel = false;
  switch (field.type) {
    case 'text':
      control = <textarea {...aria} id={id} rows={3} className={`${INPUT} resize-y`} value={text} disabled={disabled} onChange={e => set(nothing(e.target.value))} />;
      break;
    case 'markdown':
      control = <textarea {...aria} id={id} rows={8} spellCheck={false} className={`${TEXTAREA} resize-y`} value={text} disabled={disabled} onChange={e => set(nothing(e.target.value))} />;
      break;
    case 'number':
      control = <NumberInput id={id} value={value} field={field} disabled={disabled} aria={aria} onValue={set} />;
      break;
    case 'boolean':
      ownLabel = true;
      control = (
        <Switch
          id={id}
          checked={typeof value === 'boolean' ? value : defaultFor(field) === true}
          disabled={disabled}
          label={<>{label}{field.required ? <span aria-hidden> *</span> : null}</>}
          aria-invalid={aria['aria-invalid']}
          aria-describedby={aria['aria-describedby']}
          onChange={set}
        />
      );
      break;
    case 'select': {
      const base = (field.options ?? []).map(o => ({ value: o.value, label: optionLabel(`${labelPath}.${o.value}`, o.label) }));
      const fallback = defaultFor(field);
      const optional = !field.required && fallback === undefined;
      const options = optional ? [{ value: '', label: t('site.form.select.none') }, ...base] : base;
      const current = typeof value === 'string' ? value : typeof fallback === 'string' ? fallback : optional ? '' : null;
      control = (
        <Select
          id={id}
          size="md"
          width="full"
          options={options}
          value={current}
          disabled={disabled}
          required={field.required}
          invalid={message !== undefined}
          aria-describedby={aria['aria-describedby']}
          placeholder={t('site.form.select.choose')}
          onChange={v => set(v === '' ? undefined : v)}
        />
      );
      break;
    }
    case 'media':
      control = (
        <MediaPicker siteId={siteId} id={id} label={label} disabled={disabled} value={typeof value === 'string' ? value : null} onChange={v => set(v ?? undefined)} aria-invalid={aria['aria-invalid']} aria-describedby={aria['aria-describedby']} />
      );
      break;
    case 'link':
      control = (
        <LinkPicker siteId={siteId} id={id} label={label} disabled={disabled} value={(value as LinkValue | undefined) ?? null} onChange={v => set(v ?? undefined)} aria-invalid={aria['aria-invalid']} aria-describedby={aria['aria-describedby']} />
      );
      break;
    case 'form':
      control = (
        <FormPicker siteId={siteId} id={id} label={label} disabled={disabled} value={typeof value === 'string' ? value : null} onChange={v => set(v ?? undefined)} aria-invalid={aria['aria-invalid']} aria-describedby={aria['aria-describedby']} />
      );
      break;
    case 'list':
      ownLabel = true;
      control = (
        <ListField siteId={siteId} idBase={idBase} path={path} labelPath={labelPath} field={field} label={label} value={value} errors={errors} onChange={onChange} disabled={disabled} />
      );
      break;
    default:
      // string, anchor and any type a newer engine adds: a plain text input
      control = <input {...aria} id={id} type="text" autoComplete="off" className={INPUT} value={text} disabled={disabled} onChange={e => set(nothing(e.target.value))} />;
  }

  const counter = max !== undefined && isText ? (
    <span className={length > max ? 'text-error' : undefined}>{t('site.form.counter', { count: String(length), max: String(max) })}</span>
  ) : null;
  const hintText = field.type === 'markdown' ? t('site.form.markdownHint') : field.type === 'anchor' || (field.type === 'string' && field.name === 'anchor' && field.pattern) ? t('site.form.anchorHint') : null;

  return (
    <div className="text-xs space-y-1">
      {!ownLabel && (
        <label htmlFor={id} className="block text-muted">
          {label}
          {field.required ? <span aria-hidden> *</span> : null}
        </label>
      )}
      <div onBlur={() => setTouched(true)}>{control}</div>
      {hasHint && (
        <p id={hintId} className="text-subtle flex flex-wrap justify-between gap-x-3">
          <span>{hintText}</span>
          {counter}
        </p>
      )}
      {message !== undefined && <p id={errorId} role="alert" className="text-error break-words">{message}</p>}
    </div>
  );
}

export default memo(FieldControl);
