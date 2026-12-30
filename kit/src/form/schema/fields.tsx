import { useEffect, useRef, useState } from 'react';
import DropdownMenu from '../../components/DropdownMenu';
import { PermissionSelect } from '../../components/PermissionSelect';
import { MultiSelect, Select } from '../../components/Select';
import { SqlEditor } from '../../components/sql/LazySqlEditor';
import { TimeZoneSelect } from '../../components/TimeZoneSelect';
import { useApi, useOptionalConsole } from '../../extension/defineExtension';
import { FileInput } from '../../files/FileInput';
import type { PickerKind } from '../../files/kinds';
import { useOptionalKitApi } from '../../connections/useKitApi';
import { ChoiceSelect, listChoices, type Choice } from '../ChoiceSelect';
import { Switch } from '../Switch';
import { Checkbox } from '../Checkbox';
import { BUTTON_CLASS, INPUT_CLASS } from '../styles';
import { useKitLocale, useKitText } from '../../i18n/text';
import { schemaChoiceOptions, schemaChoicesFor, type SchemaChoice, type SchemaFlowContext } from './choices';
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
  /** The settings of the whole form (what a choice list that depends on another setting reads). */
  values?: Record<string, unknown>;
  /** The flow around the step, when the form is a step of one. */
  flow?: SchemaFlowContext;
  /** The form's shared chooser pick (one chooser serves every field of the form that needs it): its value, how to set it, and whether this field shows it. */
  sharedChooser?: { chosen: string | undefined; set(value: string | undefined): void; owner: boolean };
  /** The step may read `secrets.<name>`: its variables menu lists the saved secrets. */
  secrets?: boolean;
  /** The event-type field drawn as plain text (no catalog): hints the format. */
  fallbackPlaceholder?: boolean;
}

const MONO = 'font-mono';
const TEXTAREA_CLASS = `${INPUT_CLASS} ${MONO} min-h-[5rem]`;
const ICON_BUTTON = `${BUTTON_CLASS} shrink-0`;

const placeholderOf = (prop: JsonSchemaSubset) => (prop.default === undefined ? undefined : typeof prop.default === 'string' ? prop.default : JSON.stringify(prop.default));
const asText = (v: unknown) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));

export function Control(props: ControlProps) {
  if (props.kind === 'choice' || props.kind === 'choice-list') return <ServerChoiceControl {...props} />;
  if (props.kind === 'template' && schemaChoicesFor(props.prop.format)) return <ChoiceControl {...props} />;
  if (props.kind === 'list' && schemaChoicesFor(props.prop.format)) return <ChoiceListControl {...props} />;
  if (props.kind === 'list' && props.prop.items?.enum) return <EnumListControl {...props} />;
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
    case 'file': return <FileControl {...props} />;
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

const FILE_KINDS: readonly string[] = ['image', 'video', 'audio', 'font', 'document', 'any'];

/** A file in the server's storage (`format: file`, optional `fileKind` and `accept`): the file picker; the value is the file's path. Outside a Console extension, a text field. */
function FileControl(p: ControlProps) {
  const context = useOptionalConsole();
  const path = asText(p.value);
  if (!context) return <TextControl {...p} kind="text" />;
  const kind = (FILE_KINDS.includes(p.prop.fileKind ?? '') ? p.prop.fileKind : 'any') as PickerKind;
  return (
    <FileInput
      id={p.id} name={p.name} label={p.prop.title ?? p.name} fetch={context.fetch} kind={kind} accept={p.prop.accept}
      disabled={p.disabled} invalid={p.invalid} describedBy={p.describedBy} required={p.required}
      value={path ? [{ path }] : []}
      onChange={files => p.onChange(files[0]?.path ?? undefined)}
    />
  );
}

function TextControl(p: ControlProps) {
  const { t } = useKitText();
  const locale = useKitLocale();
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const multiline = p.kind === 'multiline';
  const secrets = useSecretNames(p.secrets === true && (p.kind === 'template' || p.kind === 'expression'));
  const menu = (p.kind === 'template' || p.kind === 'expression') && (p.variables.length > 0 || secrets.length > 0);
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
        items={menuEntries(p.variables, secrets, t('schemaSecretsGroup')).map(e => ({ key: e.path, label: e.label, onSelect: () => insert(e.path) }))}
      >
        {t('schemaVariables')}
      </DropdownMenu>}
    </div>
  );
}

/** The variables, then the saved secrets (`Secrets: name`), the literal `secrets.name` placeholder staying the last entry so a name can still be typed. */
function menuEntries(variables: readonly SchemaFormVariable[], secrets: readonly Choice[], group: string): { path: string; label: string }[] {
  const entry = (v: SchemaFormVariable) => ({ path: v.path, label: v.label ? `${v.label} (${v.path})` : v.path });
  const placeholder = secrets.length > 0 ? variables.filter(v => v.path === 'secrets.name') : [];
  const rest = variables.filter(v => !placeholder.includes(v));
  const saved = secrets.map(c => ({ path: `secrets.${c.value}`, label: `${group}: ${c.value}` }));
  return [...rest.map(entry), ...saved, ...placeholder.map(entry)];
}

/** The names of the saved secrets (provider `secrets`) while `enabled`; none when the server offers none or the caller may not list them. */
function useSecretNames(enabled: boolean): Choice[] {
  const api = useOptionalKitApi();
  const [names, setNames] = useState<Choice[]>([]);
  useEffect(() => {
    if (!enabled || !api) return;
    let live = true;
    listChoices(api, 'secrets').then(list => live && setNames(list), () => undefined);
    return () => { live = false; };
  }, [api, enabled]);
  return names;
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
    <Switch
      id={p.id}
      name={p.name}
      checked={p.value === true || (p.value === undefined && p.prop.default === true)}
      disabled={p.disabled}
      aria-invalid={p.invalid}
      aria-describedby={p.describedBy}
      onChange={p.onChange}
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

const NO_VALUES: Record<string, unknown> = {};

/**
 * The choices of a setting whose format the page registered a loader for: `null` when they cannot be loaded (the field is then
 * plain text), else the options to show, the search and the loading state. Loads again when what the format `depends` on changes.
 */
function useChoices(p: ControlProps, current: readonly string[]) {
  const api = useApi();
  const load = schemaChoicesFor(p.prop.format);
  const values = p.values ?? NO_VALUES;
  const registered = schemaChoiceOptions(p.prop.format);
  const needed = registered.chooser?.needed(values, p.flow) ?? false;
  // What the person picked in the chooser (only while the context is unknown; not saved in the settings)
  const [ownChosen, setOwnChosen] = useState<string | undefined>(undefined);
  const chosen = p.sharedChooser ? p.sharedChooser.chosen : ownChosen;
  const setChosen = p.sharedChooser ? p.sharedChooser.set : setOwnChosen;
  const chosenNow = needed ? chosen : undefined;
  const dependency = registered.depends?.(values, p.flow, chosenNow) ?? '';
  const valuesRef = useRef({ values, flow: p.flow, chosen: chosenNow });
  useEffect(() => { valuesRef.current = { values, flow: p.flow, chosen: chosenNow }; });
  const [choices, setChoices] = useState<readonly SchemaChoice[] | null | 'loading'>('loading');
  const [known, setKnown] = useState<readonly SchemaChoice[]>([]);
  const latest = useRef(0);

  const run = (q: string) => {
    if (!load) return Promise.resolve([] as readonly SchemaChoice[]);
    const mine = ++latest.current;
    return load({ q, api, values: valuesRef.current.values, flow: valuesRef.current.flow, chosen: valuesRef.current.chosen }).then(found => {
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
      // The current values' titles, when they are beyond the first page
      const missing = current.find(c => c !== '' && !found.some(f => f.value === c));
      if (live && missing !== undefined) await run(missing).catch(() => undefined);
    }).catch(() => live && setChoices(null));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per field and per dependency; the typed text is searched by `onSearch`
  }, [api, load, dependency]);

  const list = choices === null || choices === 'loading' ? [] : choices;
  const byValue = new Map([...known, ...list].map(c => [c.value, c]));
  const options = [...byValue.values()]
    .filter(c => list.some(l => l.value === c.value) || current.includes(c.value))
    .map(c => ({ value: c.value, label: c.label, description: c.description, mono: true }));
  return { chooser: needed && registered.chooser && (p.sharedChooser?.owner ?? true) ? <ContextChooser id={p.id} chooser={registered.chooser} value={chosen} onChange={setChosen} /> : null, failed: choices === null, loading: choices === 'loading', options, search: (q: string) => { run(q).catch(() => undefined); } };
}

/** The small list above a choice field while its context is unknown ("Statuses of project …"): a pick of another registered format. */
function ContextChooser({ id, chooser, value, onChange }: { id: string; chooser: NonNullable<ReturnType<typeof schemaChoiceOptions>['chooser']>; value: string | undefined; onChange: (v: string | undefined) => void }) {
  const api = useApi();
  const locale = useKitLocale();
  const load = schemaChoicesFor(chooser.format);
  const [list, setList] = useState<readonly SchemaChoice[]>([]);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);
  const search = (q: string) => {
    if (!load) return;
    const mine = ++latest.current;
    setLoading(true);
    load({ q, api, values: {} }).then(found => { if (mine === latest.current) { setList(found); setLoading(false); } }, () => mine === latest.current && setLoading(false));
  };
  useEffect(() => {
    if (!load) return;
    let live = true;
    load({ q: '', api, values: {} }).then(found => { if (live) { setList(found); setLoading(false); } }, () => live && setLoading(false));
    return () => { live = false; };
  }, [api, load]); // eslint-disable-line react-hooks/exhaustive-deps -- once; typing searches
  if (!load) return null;
  const label = chooser.label(locale);
  return (
    <div className="mb-2 space-y-1 rounded-lg border border-dashed border-border p-2">
      <div className="text-[11px] text-subtle">{label}</div>
      <Select
        id={`${id}-chooser`}
        label={label}
        placeholder="…"
        size="sm"
        width="full"
        searchable
        options={list.map(c => ({ value: c.value, label: c.label, description: c.description, mono: true }))}
        value={value ?? null}
        loading={loading}
        onChange={v => onChange(v)}
        onClear={() => onChange(undefined)}
        onSearch={search}
      />
    </div>
  );
}

const isTemplate = (text: string) => text.includes('{{');

/** A property with `choices` (the server's providers): the kit's choice select, typed text always accepted, a text field when nothing is offered. */
function ServerChoiceControl(p: ControlProps) {
  const api = useOptionalKitApi();
  const choices = (p.prop.choices ?? p.prop.items?.choices)!;
  const values = p.values ?? NO_VALUES;
  const params: Record<string, string | number | boolean> = { ...choices.params };
  for (const [param, key] of Object.entries(choices.paramsFrom ?? {})) {
    const sibling = values[key];
    if (typeof sibling === 'string' && sibling.trim() !== '' && !isTemplate(sibling)) params[param] = sibling;
    else if ((typeof sibling === 'number' || typeof sibling === 'boolean')) params[param] = sibling;
  }
  // Outside a Console extension there is nobody to ask: a text field
  if (!api) return p.kind === 'choice-list' ? <ListControl {...p} kind="list" /> : <TextControl {...p} kind="template" />;
  const common = {
    api, provider: choices.provider, params, allowCustom: true, fallbackToText: true,
    id: p.id, name: p.name, required: p.required, disabled: p.disabled, invalid: p.invalid, 'aria-describedby': p.describedBy,
    placeholder: placeholderOf(p.prop),
  };
  if (p.kind === 'choice-list') {
    const items = Array.isArray(p.value) ? (p.value as unknown[]).map(String) : [];
    return <ChoiceSelect {...common} multiple label={p.prop.title ?? p.name} value={items} onChange={next => p.onChange(next.length === 0 ? undefined : next)} textInput={<ListControl {...p} kind="list" />} />;
  }
  return <ChoiceSelect {...common} value={asText(p.value)} onChange={v => p.onChange(v === '' ? undefined : v)} textInput={<TextControl {...p} kind="template" />} />;
}

function ChoicesNote({ id, format }: { id: string; format: string | undefined }) {
  const { t } = useKitText();
  return schemaChoiceOptions(format).note ? <p id={`${id}-note`} className="text-xs text-subtle">{t('schemaChoicesUnavailable')}</p> : null;
}

/** A setting whose format the page registered a loader for (`registerSchemaChoices`): a searchable list, free text still allowed. */
function ChoiceControl(p: ControlProps) {
  const { t } = useKitText();
  const current = asText(p.value);
  const { chooser, failed, loading, options, search } = useChoices(p, [current]);

  if (failed) {
    return (
      <div className="space-y-1">
        <TextControl {...p} kind="template" />
        <ChoicesNote id={p.id} format={p.prop.format} />
      </div>
    );
  }
  return (
    <div>
      {chooser}
    <Select
      id={p.id}
      name={p.name}
      size="md"
      width="full"
      searchable
      options={options}
      value={current || null}
      loading={loading}
      disabled={p.disabled}
      required={p.required}
      invalid={p.invalid}
      aria-describedby={p.describedBy}
      placeholder={placeholderOf(p.prop) ?? t('schemaChoicePlaceholder')}
      onChange={v => p.onChange(v)}
      onSearch={search}
      onCreate={text => text.trim()}
      isCreatable={text => text.trim() !== ''}
    />
  </div>
  );
}

/** A list setting whose format has a loader: several choices from the server's list, text typed in is added as it is. */
function ChoiceListControl(p: ControlProps) {
  const { t } = useKitText();
  const items = Array.isArray(p.value) ? (p.value as unknown[]).map(String) : [];
  const { chooser, failed, loading, options, search } = useChoices(p, items);
  if (failed) {
    return (
      <div className="space-y-1">
        <ListControl {...p} />
        <ChoicesNote id={p.id} format={p.prop.format} />
      </div>
    );
  }
  return (
    <div>
      {chooser}
    <MultiSelect
      id={p.id}
      name={p.name}
      size="md"
      width="full"
      searchable
      options={options}
      value={items}
      loading={loading}
      disabled={p.disabled}
      required={p.required}
      invalid={p.invalid}
      aria-describedby={p.describedBy}
      label={p.prop.title ?? p.name}
      placeholder={t('schemaChoicePlaceholder')}
      onChange={next => p.onChange(next.length === 0 ? undefined : next)}
      onSearch={search}
      onCreate={text => text.trim()}
      isCreatable={text => text.trim() !== ''}
    />
  </div>
  );
}

/** A list whose items are one of a few fixed values: a checkbox for each. */
function EnumListControl(p: ControlProps) {
  const options = (p.prop.items?.enum ?? []).map(String);
  const items = Array.isArray(p.value) ? (p.value as unknown[]).map(String) : [];
  const toggle = (option: string, on: boolean) => {
    const next = on ? [...items, option] : items.filter(i => i !== option);
    // The order of the options, not of the clicks
    const ordered = [...options.filter(o => next.includes(o)), ...next.filter(o => !options.includes(o))];
    p.onChange(ordered.length === 0 ? undefined : ordered);
  };
  return (
    <div id={p.id} role="group" aria-label={p.prop.title ?? p.name} aria-describedby={p.describedBy} className="flex flex-wrap gap-x-4 gap-y-1">
      {options.map(option => (
        <Checkbox key={option} className="items-center" checked={items.includes(option)} disabled={p.disabled} aria-invalid={p.invalid} onChange={on => toggle(option, on)} label={option} />
      ))}
    </div>
  );
}

interface CatalogEntry { type: string; description?: string; group?: string }

/** An event type: the `event-types` provider (searched on the server); with no such route, or nothing offered, the catalog's first 100, else plain text. Typed text (a pattern, a template) is accepted. */
function EventTypeControl(p: ControlProps) {
  const api = useOptionalKitApi();
  if (!api) return <CatalogEventTypeControl {...p} />;
  return (
    <ChoiceSelect
      api={api} provider="event-types" allowCustom fallbackToText
      id={p.id} name={p.name} required={p.required} disabled={p.disabled} invalid={p.invalid} aria-describedby={p.describedBy}
      placeholder={placeholderOf(p.prop)}
      value={asText(p.value)} onChange={v => p.onChange(v === '' ? undefined : v)}
      textInput={<CatalogEventTypeControl {...p} />}
    />
  );
}

function CatalogEventTypeControl(p: ControlProps) {
  const api = useApi();
  const [entries, setEntries] = useState<CatalogEntry[] | null | 'loading'>('loading');
  useEffect(() => {
    let live = true;
    api.get<{ items?: CatalogEntry[] }>('/api/v1/qd/events/catalog?size=100', { quiet: true })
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
