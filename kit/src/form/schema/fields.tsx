import { useEffect, useRef, useState } from 'react';
import DropdownMenu from '../../components/DropdownMenu';
import { PermissionSelect } from '../../components/PermissionSelect';
import { Select } from '../../components/Select';
import { SqlEditor } from '../../components/sql/LazySqlEditor';
import { TimeZoneSelect } from '../../components/TimeZoneSelect';
import { useApi } from '../../extension/defineExtension';
import { BUTTON_CLASS, INPUT_CLASS } from '../styles';
import { useKitLocale, useKitText } from '../../i18n/text';
import { schemaChoicesFor, type SchemaChoice } from './choices';
import { jsonText, type FieldKind, type JsonSchemaSubset } from './schema';

/** A value a template or expression field can refer to, offered in its "variables" menu. */
export interface SchemaFormVariable {
  /** What is inserted, e.g. `steps.fetch.output.status`. */
  path: string;
  label?: string;
  type?: string;
}

export interface ControlProps {
  id: string;
  name: string;
  kind: FieldKind;
  prop: JsonSchemaSubset;
  value: unknown;
  onChange: (value: unknown) => void;
  disabled: boolean;
  invalid: boolean;
  describedBy?: string;
  required: boolean;
  variables: readonly SchemaFormVariable[];
  /** The event-type field drawn as plain text (no catalog): hints the format. */
  fallbackPlaceholder?: boolean;
}

const MONO = 'font-mono';
const TEXTAREA_CLASS = `${INPUT_CLASS} ${MONO} min-h-[5rem]`;
const ICON_BUTTON = `${BUTTON_CLASS} shrink-0`;

const placeholderOf = (prop: JsonSchemaSubset) => (prop.default === undefined ? undefined : typeof prop.default === 'string' ? prop.default : JSON.stringify(prop.default));
const asText = (v: unknown) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));

export function Control(props: ControlProps) {
  if (props.kind === 'template' && schemaChoicesFor(props.prop.format)) return <ChoiceControl {...props} />;
  switch (props.kind) {
    case 'boolean': return <BooleanControl {...props} />;
    case 'enum': return <EnumControl {...props} />;
    case 'number': return <NumberControl {...props} />;
    case 'list': return <ListControl {...props} />;
    case 'map': return <MapControl {...props} />;
    case 'json': return <JsonControl {...props} />;
    case 'event-type': return <EventTypeControl {...props} />;
    case 'permission': return <PermissionControl {...props} />;
    case 'time-zone': return <TimeZoneControl {...props} />;
    case 'sql': return <SqlControl {...props} />;
    default: return <TextControl {...props} />;
  }
}

const aria = (p: ControlProps) => ({ 'aria-invalid': p.invalid, 'aria-describedby': p.describedBy, 'aria-required': p.required || undefined });

/** A SQL statement (`format: sql`): the Console's SQL editor, with highlighting; no variables menu (values are bound as parameters, never spliced in). */
function SqlControl(p: ControlProps) {
  return (
    <SqlEditor
      value={asText(p.value)}
      onChange={p.onChange}
      onRun={() => undefined}
      dialect="standard"
      ariaLabel={p.prop.title ?? p.name}
      placeholder={placeholderOf(p.prop)}
    />
  );
}

function TextControl(p: ControlProps) {
  const { t } = useKitText();
  const locale = useKitLocale();
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const multiline = p.kind === 'multiline';
  const menu = (p.kind === 'template' || p.kind === 'expression') && p.variables.length > 0;
  const hint = p.kind === 'cron' ? t('schemaCronHint') : p.kind === 'duration' ? t('schemaDurationHint') : undefined;
  const text = asText(p.value);

  const insert = (path: string) => {
    const el = ref.current;
    const snippet = p.kind === 'template' ? `{{ ${path} }}` : path;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    p.onChange(text.slice(0, start) + snippet + text.slice(end));
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(start + snippet.length, start + snippet.length);
      }
    });
  };

  const common = {
    id: p.id,
    name: p.name,
    ref,
    value: text,
    disabled: p.disabled,
    placeholder: hint ? undefined : placeholderOf(p.prop) ?? (p.fallbackPlaceholder ? t('schemaEventPlaceholder') : undefined),
    title: hint,
    ...aria(p),
    onChange: (e: { target: { value: string } }) => p.onChange(e.target.value),
  };
  const field = multiline || (p.kind === 'template' && text.includes('\n'))
    ? <textarea {...common} className={TEXTAREA_CLASS} />
    : <input {...common} type="text" autoComplete="off" spellCheck={false} className={p.kind === 'command' || p.kind === 'expression' || p.kind === 'cron' ? `${INPUT_CLASS} ${MONO}` : INPUT_CLASS} />;
  if (!menu) return field;
  return (
    <div className="flex items-start gap-2">
      <div className="flex-1 min-w-0">{field}</div>
      {p.disabled ? <button type="button" className={ICON_BUTTON} disabled>{t('schemaVariables')}</button> : <DropdownMenu
        label={t('schemaVariablesFor', { name: itemName(p, locale) })}
        buttonClassName={ICON_BUTTON}
        items={p.variables.map(v => ({ key: v.path, label: v.label ? `${v.label} (${v.path})` : v.path, onSelect: () => insert(v.path) }))}
      >
        {t('schemaVariables')}
      </DropdownMenu>}
    </div>
  );
}

/** What a list or map is called in its buttons and labels: its title, first letter lower case unless it starts an acronym (`Expected status` → `expected status`, `HTTP headers` stays), else its key. */
export function itemName(p: { name: string; prop: { title?: string } }, locale?: string): string {
  const title = p.prop.title;
  if (!title) return p.name;
  // German capitalizes its nouns
  if (locale === 'de') return title;
  return /^[A-Z][a-z]/.test(title) ? title.charAt(0).toLowerCase() + title.slice(1) : title;
}

function NumberControl(p: ControlProps) {
  return (
    <input
      id={p.id}
      name={p.name}
      type="number"
      step={p.prop.type === 'integer' ? 1 : 'any'}
      min={p.prop.minimum}
      max={p.prop.maximum}
      value={asText(p.value)}
      disabled={p.disabled}
      placeholder={placeholderOf(p.prop)}
      className={INPUT_CLASS}
      {...aria(p)}
      onChange={e => p.onChange(e.target.value === '' ? undefined : Number(e.target.value))}
    />
  );
}

function BooleanControl(p: ControlProps) {
  return (
    <input
      id={p.id}
      name={p.name}
      type="checkbox"
      checked={p.value === true || (p.value === undefined && p.prop.default === true)}
      disabled={p.disabled}
      className="h-4 w-4 accent-primary"
      {...aria(p)}
      onChange={e => p.onChange(e.target.checked)}
    />
  );
}

function EnumControl(p: ControlProps) {
  const options = (p.prop.enum ?? []).map(o => ({ value: String(o), label: String(o) }));
  const current = p.value === undefined || p.value === null || p.value === '' ? null : String(p.value);
  return (
    <Select
      id={p.id}
      name={p.name}
      size="md"
      width="full"
      options={options}
      value={current}
      disabled={p.disabled}
      required={p.required}
      placeholder={placeholderOf(p.prop)}
      invalid={p.invalid}
      aria-describedby={p.describedBy}
      onChange={v => p.onChange((p.prop.enum ?? []).find(o => String(o) === v) ?? v)}
    />
  );
}

function PermissionControl(p: ControlProps) {
  return (
    <PermissionSelect
      id={p.id}
      name={p.name}
      size="md"
      width="full"
      value={asText(p.value) || null}
      disabled={p.disabled}
      required={p.required}
      invalid={p.invalid}
      aria-describedby={p.describedBy}
      onChange={v => p.onChange(v === '' ? undefined : v)}
    />
  );
}

function TimeZoneControl(p: ControlProps) {
  return (
    <TimeZoneSelect
      id={p.id}
      name={p.name}
      size="md"
      width="full"
      value={asText(p.value) || null}
      disabled={p.disabled}
      required={p.required}
      invalid={p.invalid}
      aria-describedby={p.describedBy}
      onChange={v => p.onChange(v === '' ? undefined : v)}
    />
  );
}

/** A setting whose format the page registered a loader for (`registerSchemaChoices`): a searchable list, free text still allowed. */
function ChoiceControl(p: ControlProps) {
  const api = useApi();
  const { t } = useKitText();
  const load = schemaChoicesFor(p.prop.format);
  const [choices, setChoices] = useState<readonly SchemaChoice[] | null | 'loading'>('loading');
  const [known, setKnown] = useState<readonly SchemaChoice[]>([]);
  const latest = useRef(0);
  const current = asText(p.value);

  const run = (q: string) => {
    if (!load) return Promise.resolve([] as readonly SchemaChoice[]);
    const mine = ++latest.current;
    return load({ q, api }).then(found => {
      if (mine === latest.current) {
        setChoices(found);
        setKnown(k => [...new Map([...k, ...found].map(c => [c.value, c])).values()]);
      }
      return found;
    });
  };

  useEffect(() => {
    let live = true;
    run('').then(async found => {
      // The current value's title, when its job is beyond the first page
      if (live && current !== '' && !found.some(c => c.value === current)) await run(current).catch(() => undefined);
    }).catch(() => live && setChoices(null));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per field; the typed text is searched by `onSearch`
  }, [api, load]);

  if (choices === null) return <TextControl {...p} kind="template" />;
  const list = choices === 'loading' ? [] : choices;
  const byValue = new Map([...known, ...list].map(c => [c.value, c]));
  const options = [...byValue.values()]
    .filter(c => list.some(l => l.value === c.value) || c.value === current)
    .map(c => ({ value: c.value, label: c.label, description: c.description, mono: true }));
  return (
    <Select
      id={p.id}
      name={p.name}
      size="md"
      width="full"
      searchable
      options={options}
      value={current || null}
      loading={choices === 'loading'}
      disabled={p.disabled}
      required={p.required}
      invalid={p.invalid}
      aria-describedby={p.describedBy}
      placeholder={placeholderOf(p.prop) ?? t('schemaChoicePlaceholder')}
      onChange={v => p.onChange(v)}
      onSearch={q => { run(q).catch(() => undefined); }}
      onCreate={text => text.trim()}
      isCreatable={text => text.trim() !== ''}
    />
  );
}

interface CatalogEntry { type: string; description?: string; group?: string }

function EventTypeControl(p: ControlProps) {
  const api = useApi();
  const [entries, setEntries] = useState<CatalogEntry[] | null | 'loading'>('loading');
  useEffect(() => {
    let live = true;
    api.get<{ items?: CatalogEntry[] }>('/api/v1/qcli/events/catalog?size=100', { quiet: true })
      .then(r => live && setEntries(Array.isArray(r?.items) && r.items.length > 0 ? r.items : null))
      .catch(() => live && setEntries(null));
    return () => { live = false; };
  }, [api]);

  if (entries === null) return <TextControl {...p} kind="text" fallbackPlaceholder />;
  const list = entries === 'loading' ? [] : entries;
  const groups = new Map<string, CatalogEntry[]>();
  for (const e of list) groups.set(e.group ?? '', [...(groups.get(e.group ?? '') ?? []), e]);
  const options = [...groups].map(([label, items]) => ({
    label,
    options: items.map(e => ({ value: e.type, label: e.type, description: e.description, mono: true })),
  }));
  const current = asText(p.value) || null;
  return (
    <Select
      id={p.id}
      name={p.name}
      size="md"
      width="full"
      searchable
      options={options.length === 1 && options[0].label === '' ? options[0].options : options}
      value={current}
      loading={entries === 'loading'}
      disabled={p.disabled}
      required={p.required}
      invalid={p.invalid}
      aria-describedby={p.describedBy}
      placeholder={placeholderOf(p.prop)}
      onChange={v => p.onChange(v)}
      onCreate={text => text.trim()}
      isCreatable={text => text.trim() !== ''}
    />
  );
}

function ListControl(p: ControlProps) {
  const { t } = useKitText();
  const locale = useKitLocale();
  const numeric = p.prop.items?.type !== 'string';
  const items = Array.isArray(p.value) ? (p.value as unknown[]) : [];
  const set = (next: unknown[]) => p.onChange(next.length === 0 ? undefined : next);
  const parse = (text: string) => (numeric && text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : text);
  return (
    <div className="space-y-2" id={p.id} role="group" aria-label={itemName(p, locale)}>
      {items.map((item, i) => (
        <div key={i} className="flex items-center gap-2">
          <input
            type="text"
            aria-label={`${itemName(p, locale)} ${i + 1}`}
            value={asText(item)}
            disabled={p.disabled}
            className={INPUT_CLASS}
            aria-invalid={p.invalid}
            onChange={e => set(items.map((x, j) => (j === i ? parse(e.target.value) : x)))}
          />
          <button type="button" className={ICON_BUTTON} disabled={p.disabled} aria-label={t('schemaRemove', { name: itemName(p, locale), n: i + 1 })} onClick={() => set(items.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button type="button" className={BUTTON_CLASS} disabled={p.disabled} onClick={() => p.onChange([...items, ''])}>
        {t('schemaAdd', { name: itemName(p, locale) })}
      </button>
    </div>
  );
}

const isStringMap = (v: unknown): v is Record<string, string> =>
  v === undefined || (typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every(x => typeof x === 'string'));

function MapControl(p: ControlProps) {
  const { t } = useKitText();
  const locale = useKitLocale();
  const [asJson, setAsJson] = useState(() => !isStringMap(p.value));
  const [rows, setRows] = useState<[string, string][]>(() => (isStringMap(p.value) ? Object.entries(p.value ?? {}) : []));
  // The value changed from outside (undo, redo, another selection): the rows follow it; rows without a key yet are not part of the value
  const rowsRef = useRef(rows);
  useEffect(() => { rowsRef.current = rows; });
  useEffect(() => {
    if (!isStringMap(p.value)) return;
    const own = JSON.stringify(Object.fromEntries(rowsRef.current.filter(([k]) => k !== '')));
    if (JSON.stringify(p.value ?? {}) !== own) setRows(Object.entries(p.value ?? {}));
  }, [p.value]);
  const emit = (next: [string, string][]) => {
    setRows(next);
    const obj: Record<string, string> = {};
    for (const [k, v] of next) if (k !== '') obj[k] = v;
    p.onChange(Object.keys(obj).length === 0 ? undefined : obj);
  };
  const toggle = () => {
    if (asJson) setRows(isStringMap(p.value) ? Object.entries(p.value ?? {}) : []);
    setAsJson(!asJson);
  };
  return (
    <div className="space-y-2">
      {asJson ? <JsonControl {...p} /> : (
        <div className="space-y-2" id={p.id} role="group" aria-label={itemName(p, locale)}>
          {rows.map(([k, v], i) => (
            <div key={i} className="flex items-center gap-2">
              <input type="text" aria-label={t('schemaKeyOf', { name: itemName(p, locale), n: i + 1 })} value={k} disabled={p.disabled} className={`${INPUT_CLASS} ${MONO}`} placeholder={t('schemaKeyPlaceholder')}
                onChange={e => emit(rows.map((r, j) => (j === i ? [e.target.value, r[1]] : r)))} />
              <input type="text" aria-label={t('schemaValueOf', { name: itemName(p, locale), n: i + 1 })} value={v} disabled={p.disabled} className={`${INPUT_CLASS} ${MONO}`} placeholder={t('schemaValuePlaceholder')}
                onChange={e => emit(rows.map((r, j) => (j === i ? [r[0], e.target.value] : r)))} />
              {p.variables.length > 0 && !p.disabled && (
                <DropdownMenu
                  label={t('schemaVariablesFor', { name: t('schemaValueOf', { name: itemName(p, locale), n: i + 1 }) })}
                  buttonClassName={ICON_BUTTON}
                  items={p.variables.map(x => ({ key: x.path, label: x.label ? `${x.label} (${x.path})` : x.path, onSelect: () => emit(rows.map((r, j) => (j === i ? [r[0], `${r[1]}{{ ${x.path} }}`] : r))) }))}
                >
                  {t('schemaVariables')}
                </DropdownMenu>
              )}
              <button type="button" className={ICON_BUTTON} disabled={p.disabled} aria-label={t('schemaRemove', { name: itemName(p, locale), n: i + 1 })} onClick={() => emit(rows.filter((_, j) => j !== i))}>×</button>
            </div>
          ))}
          <button type="button" className={BUTTON_CLASS} disabled={p.disabled} onClick={() => setRows([...rows, ['', '']])}>{t('schemaAdd', { name: itemName(p, locale) })}</button>
        </div>
      )}
      {isStringMap(p.value) && (
        <button type="button" className="text-xs text-primary hover:underline disabled:opacity-60" disabled={p.disabled} onClick={toggle}>
          {asJson ? t('schemaEditPairs') : t('schemaEditJson')}
        </button>
      )}
    </div>
  );
}

/** Free JSON: the parsed value while the text parses, the text as typed while it does not (validation then reports it). */
function JsonControl(p: ControlProps) {
  const [text, setText] = useState(() => jsonText(p.value));
  const last = useRef(p.value);
  useEffect(() => {
    if (p.value !== last.current) {
      last.current = p.value;
      setText(jsonText(p.value));
    }
  }, [p.value]);
  return (
    <textarea
      id={p.id}
      name={p.name}
      value={text}
      disabled={p.disabled}
      spellCheck={false}
      className={TEXTAREA_CLASS}
      placeholder={placeholderOf(p.prop)}
      {...aria(p)}
      onChange={e => {
        const next = e.target.value;
        setText(next);
        let out: unknown = next === '' ? undefined : next;
        if (next.trim() !== '') {
          try { out = JSON.parse(next); } catch { /* kept as typed */ }
        }
        last.current = out;
        p.onChange(out);
      }}
    />
  );
}
