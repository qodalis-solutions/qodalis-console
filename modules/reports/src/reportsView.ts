import type {
  BlockType, DefinitionSource, ReportBlock, ReportChartDef, ReportDataset, ReportDefinition, ReportParameter, ReportProvider, ReportQueryCondition, ReportQueryModel, ReportSource, Schedule, ScheduleInput,
} from './api';

/** What the viewer may do (the plugin's permissions). */
export interface Abilities {
  read: boolean;
  run: boolean;
  write: boolean;
  schedule: boolean;
  admin: boolean;
}

export function abilities(hasPermission: (permission: string) => boolean): Abilities {
  return {
    read: hasPermission('reports:read'),
    run: hasPermission('reports:run'),
    write: hasPermission('reports:write'),
    schedule: hasPermission('reports:schedule'),
    admin: hasPermission('reports:admin'),
  };
}

export const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const PARAMETER_KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/;
export const BLOCK_ID_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
export const DATASET_ID_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/;

// ---------------------------------------------------------------------------------------------------------------
// Parameter values of the form

export interface RangeValue {
  /** A preset name, or '' for a custom range. */
  preset: string;
  from: string;
  to: string;
}
export type ParamValue = string | boolean | string[] | RangeValue;
export type ParamValues = Record<string, ParamValue>;

export const staticOptions = (p: ReportParameter) => (Array.isArray(p.options) ? p.options : []);
export const datasetOptions = (p: ReportParameter) => (p.options && !Array.isArray(p.options) ? p.options : null);

/** The form's starting value of a parameter, from its default. */
export function defaultValue(p: ReportParameter): ParamValue {
  const d = p.default;
  switch (p.type) {
    case 'boolean':
      return d === true;
    case 'multiEnum':
      return Array.isArray(d) ? d.map(String) : [];
    case 'dateRange':
      if (typeof d === 'string') return { preset: d, from: '', to: '' };
      if (d && typeof d === 'object') return { preset: '', from: String((d as RangeValue).from ?? '').slice(0, 10), to: shiftDay(String((d as RangeValue).to ?? ''), -1) };
      return { preset: '', from: '', to: '' };
    default:
      return d === undefined || d === null ? '' : String(d);
  }
}

export function defaultValues(parameters: ReportParameter[]): ParamValues {
  return Object.fromEntries(parameters.map(p => [p.key, defaultValue(p)]));
}

const isEmpty = (p: ReportParameter, v: ParamValue | undefined): boolean => {
  if (v === undefined) return true;
  if (p.type === 'dateRange') {
    const r = v as RangeValue;
    return !r.preset && !(r.from && r.to);
  }
  if (p.type === 'multiEnum') return (v as string[]).length === 0;
  if (p.type === 'boolean') return false;
  return String(v).trim() === '';
};

export type ParamProblem = 'required' | 'number' | 'integer' | 'min' | 'max' | 'range' | 'minLength' | 'maxLength';

/** What is wrong with each parameter's value (empty when the form can run). */
export function paramProblems(parameters: ReportParameter[], values: ParamValues): Record<string, { code: ParamProblem; bound?: number }> {
  const out: Record<string, { code: ParamProblem; bound?: number }> = {};
  for (const p of parameters) {
    const v = values[p.key];
    if (isEmpty(p, v)) {
      if (p.required) out[p.key] = { code: 'required' };
      continue;
    }
    if (p.type === 'number' || p.type === 'integer') {
      const n = Number(v);
      if (!Number.isFinite(n)) out[p.key] = { code: 'number' };
      else if (p.type === 'integer' && !Number.isInteger(n)) out[p.key] = { code: 'integer' };
      else if (p.min !== undefined && n < p.min) out[p.key] = { code: 'min', bound: p.min };
      else if (p.max !== undefined && n > p.max) out[p.key] = { code: 'max', bound: p.max };
    } else if (p.type === 'string') {
      const length = String(v).length;
      if (p.min !== undefined && length < p.min) out[p.key] = { code: 'minLength', bound: p.min };
      else if (p.max !== undefined && length > p.max) out[p.key] = { code: 'maxLength', bound: p.max };
    } else if (p.type === 'dateRange') {
      const r = v as RangeValue;
      if (!r.preset && r.from && r.to && r.from > r.to) out[p.key] = { code: 'range' };
    }
  }
  return out;
}

const DAY = 86_400_000;
/** `YYYY-MM-DD` shifted by whole days (UTC arithmetic on a calendar date). */
export function shiftDay(date: string, days: number): string {
  const t = Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(t) ? date : new Date(t + days * DAY).toISOString().slice(0, 10);
}

/**
 * The `params` of a run request. An optional parameter without a value is `null`. A custom date range is
 * `{ from, to }` where `to` (exclusive) is the start of the day after the picked last day.
 */
export function toRequestParams(parameters: ReportParameter[], values: ParamValues): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const p of parameters) {
    const v = values[p.key];
    if (isEmpty(p, v)) {
      out[p.key] = null;
      continue;
    }
    switch (p.type) {
      case 'number':
      case 'integer':
        out[p.key] = Number(v);
        break;
      case 'boolean':
        out[p.key] = v === true;
        break;
      case 'dateRange': {
        const r = v as RangeValue;
        out[p.key] = r.preset ? r.preset : { from: r.from, to: shiftDay(r.to, 1) };
        break;
      }
      default:
        out[p.key] = v;
    }
  }
  return out;
}

const PREFIX = 'p.';

/** The share-link query of the values: `p.<key>=…` (`p.range=last-7-days` or `p.range=2026-01-01..2026-02-01`; a multiEnum repeats the key). */
export function paramsToQuery(parameters: ReportParameter[], values: ParamValues): [string, string][] {
  const out: [string, string][] = [];
  for (const p of parameters) {
    const v = values[p.key];
    if (isEmpty(p, v)) continue;
    if (p.type === 'multiEnum') for (const item of v as string[]) out.push([PREFIX + p.key, item]);
    else if (p.type === 'dateRange') {
      const r = v as RangeValue;
      out.push([PREFIX + p.key, r.preset || `${r.from}..${r.to}`]);
    } else if (p.type === 'boolean') out.push([PREFIX + p.key, v === true ? 'true' : 'false']);
    else out.push([PREFIX + p.key, String(v)]);
  }
  return out;
}

/** The values of a link's query over the defaults (keys that are not parameters are ignored). */
export function paramsFromQuery(parameters: ReportParameter[], query: URLSearchParams): ParamValues {
  const values = defaultValues(parameters);
  for (const p of parameters) {
    const all = query.getAll(PREFIX + p.key);
    if (all.length === 0) continue;
    const first = all[0];
    if (p.type === 'multiEnum') values[p.key] = all;
    else if (p.type === 'boolean') values[p.key] = first === 'true';
    else if (p.type === 'dateRange') {
      const [from, to] = first.split('..');
      values[p.key] = to !== undefined ? { preset: '', from, to } : { preset: first, from: '', to: '' };
    } else values[p.key] = first;
  }
  return values;
}

/** The form's values for the params a stored run (or schedule) holds: presets stay presets, `{ from, to }` become custom ranges. */
export function valuesFromRequest(parameters: ReportParameter[], params: Record<string, unknown>): ParamValues {
  const values = defaultValues(parameters);
  for (const p of parameters) {
    const v = params[p.key];
    if (v === undefined || v === null) continue;
    if (p.type === 'dateRange') {
      values[p.key] = typeof v === 'string' ? { preset: v, from: '', to: '' } : { preset: '', from: String((v as RangeValue).from ?? '').slice(0, 10), to: shiftDay(String((v as RangeValue).to ?? ''), -1) };
    } else if (p.type === 'multiEnum') values[p.key] = Array.isArray(v) ? v.map(String) : [String(v)];
    else if (p.type === 'boolean') values[p.key] = v === true;
    else values[p.key] = String(v);
  }
  return values;
}

// ---------------------------------------------------------------------------------------------------------------
// Layout

/** Full class names (Tailwind reads them from the source): `col-span-<width>` from `sm`, one column below it. */
const SPANS: Record<number, string> = {
  1: 'sm:col-span-1', 2: 'sm:col-span-2', 3: 'sm:col-span-3', 4: 'sm:col-span-4', 5: 'sm:col-span-5', 6: 'sm:col-span-6',
  7: 'sm:col-span-7', 8: 'sm:col-span-8', 9: 'sm:col-span-9', 10: 'sm:col-span-10', 11: 'sm:col-span-11', 12: 'sm:col-span-12',
};

export const clampWidth = (width: number | undefined): number => (typeof width === 'number' && Number.isFinite(width) ? Math.min(12, Math.max(1, Math.round(width))) : 12);
export const spanClass = (width: number | undefined) => `col-span-1 ${SPANS[clampWidth(width)]}`;

// ---------------------------------------------------------------------------------------------------------------
// Builder: new things and validation

export function newBlock(type: BlockType, existing: ReportBlock[], dataset = ''): ReportBlock {
  let n = existing.length + 1;
  while (existing.some(b => b.id === `b${n}`)) n++;
  const id = `b${n}`;
  switch (type) {
    case 'stat':
      return { id, type, width: 3, dataset, value: '' };
    case 'table':
      return { id, type, width: 12, dataset };
    case 'chart':
      return { id, type, width: 6, dataset, chart: { kind: 'line', x: '', series: [{ column: '' }] } };
    default:
      return { id, type: 'text', width: 12, markdown: '' };
  }
}

/** A new dataset in query mode (`data<n>`) on a source of a provider. */
export function newDataset(existing: ReportDataset[], provider = '', source = ''): ReportDataset {
  let n = existing.length + 1;
  while (existing.some(d => d.id === `data${n}`)) n++;
  return { id: `data${n}`, source: { provider, source, query: '' } };
}

/** The value a source has in the picker. */
export const sourceKey = (provider: string, source: string) => `${provider}::${source}`;

/** The sources by provider, in the order of the providers (a provider the server did not list comes after them, titled by its id). */
export function groupSources(providers: ReportProvider[], sources: ReportSource[]): { provider: ReportProvider; sources: ReportSource[] }[] {
  const groups = providers.map(provider => ({ provider, sources: sources.filter(s => s.provider === provider.id) }));
  const known = new Set(providers.map(p => p.id));
  for (const id of new Set(sources.map(s => s.provider))) if (!known.has(id)) groups.push({ provider: { id, title: id }, sources: sources.filter(s => s.provider === id) });
  return groups.filter(g => g.sources.length > 0);
}

/** The parameters a code source declares that the report does not have yet (by key). */
export const missingParameters = (declared: ReportParameter[] | undefined, existing: ReportParameter[]): ReportParameter[] =>
  (declared ?? []).filter(p => !existing.some(e => e.key === p.key));

/** What a source offers the editor: the visual builder (when the server has one), a query, or neither (a code source). */
export const sourceModes = (info: ReportSource | undefined, builderEnabled: boolean) => ({
  builder: !!info?.capabilities.builder && builderEnabled,
  query: !!info?.capabilities.query,
});

export const newDefinition = (): ReportDefinition => ({ id: '', title: '', parameters: [], datasets: [], blocks: [] });

export interface DefinitionProblem {
  /** Where (`title`, `parameters[0].key`, `blocks[1].dataset`…). */
  path: string;
  /** A message key suffix (`problem.<code>`) and its parameter. */
  code: string;
  detail?: string;
}

const columnsOf = (model: ReportQueryModel) => model.columns.length;

/** What stops a save: the client checks what the server will refuse (ids, references, empty required parts). */
export function validateDefinition(def: ReportDefinition, options: { isNew: boolean }): DefinitionProblem[] {
  const out: DefinitionProblem[] = [];
  const add = (path: string, code: string, detail?: string) => out.push({ path, code, detail });
  if (options.isNew && !ID_PATTERN.test(def.id)) add('id', def.id ? 'idFormat' : 'required');
  if (!def.title.trim()) add('title', 'required');
  const keys = new Set<string>();
  def.parameters.forEach((p, i) => {
    if (!PARAMETER_KEY_PATTERN.test(p.key)) add(`parameters[${i}].key`, p.key ? 'keyFormat' : 'required');
    else if (keys.has(p.key)) add(`parameters[${i}].key`, 'duplicate', p.key);
    keys.add(p.key);
    if (!p.label.trim()) add(`parameters[${i}].label`, 'required');
    if ((p.type === 'enum' || p.type === 'multiEnum') && Array.isArray(p.options) && p.options.length === 0) add(`parameters[${i}].options`, 'options');
    if (p.type === 'enum' || p.type === 'multiEnum') {
      if (Array.isArray(p.options) ? p.options.some(o => !o.value.trim()) : false) add(`parameters[${i}].options`, 'optionValue');
    }
    if ((p.type === 'number' || p.type === 'integer') && p.min !== undefined && p.max !== undefined && p.min > p.max) add(`parameters[${i}].min`, 'minMax');
  });
  const datasetIds = new Set<string>();
  def.datasets.forEach((d, i) => {
    if (!DATASET_ID_PATTERN.test(d.id)) add(`datasets[${i}].id`, d.id ? 'idFormat' : 'required');
    else if (datasetIds.has(d.id)) add(`datasets[${i}].id`, 'duplicate', d.id);
    datasetIds.add(d.id);
    const s = d.source;
    if (!s.provider || !s.source) add(`datasets[${i}].source`, 'required');
    if (s.model) {
      if (!s.model.from.table) add(`datasets[${i}].table`, 'required');
      if (columnsOf(s.model) === 0) add(`datasets[${i}].columns`, 'columns');
      else if (s.model.columns.some(c => !c.column)) add(`datasets[${i}].columns`, 'columnEmpty');
      (s.model.joins ?? []).forEach((j, k) => {
        if (!j.table || j.on.length === 0 || j.on.some(o => !o.left || !o.right)) add(`datasets[${i}].joins[${k}]`, 'join');
      });
      if ((s.model.orderBy ?? []).some(o => !o.column)) add(`datasets[${i}].orderBy`, 'order');
      (s.model.where ?? []).forEach((c, k) => {
        if (!c.column || conditionProblem(c)) add(`datasets[${i}].where[${k}]`, 'condition');
      });
    } else if (s.query !== undefined && !s.query.trim()) add(`datasets[${i}].query`, 'required');
  });
  const blockIds = new Set<string>();
  if (def.blocks.length === 0) add('blocks', 'blocks');
  def.blocks.forEach((b, i) => {
    if (!b.id.trim()) add(`blocks[${i}].id`, 'required');
    else if (!BLOCK_ID_PATTERN.test(b.id)) add(`blocks[${i}].id`, 'blockIdFormat');
    else if (blockIds.has(b.id)) add(`blocks[${i}].id`, 'duplicate', b.id);
    blockIds.add(b.id);
    if (b.width !== undefined && (!Number.isInteger(b.width) || b.width < 1 || b.width > 12)) add(`blocks[${i}].width`, 'width');
    if (b.type === 'text') {
      if (!b.markdown.trim()) add(`blocks[${i}].markdown`, 'required');
      return;
    }
    if (!b.dataset || !datasetIds.has(b.dataset)) add(`blocks[${i}].dataset`, 'dataset');
    if (b.type === 'stat' && !b.value) add(`blocks[${i}].value`, 'required');
    if (b.type === 'chart') {
      if (!b.chart.x) add(`blocks[${i}].x`, 'required');
      if (b.chart.series.length === 0 || b.chart.series.some(s => !s.column)) add(`blocks[${i}].series`, 'series');
      if (b.chart.kind === 'donut' && b.chart.series.length > 1) add(`blocks[${i}].series`, 'donutSeries');
    }
  });
  return out;
}

/** A condition that lacks its value (or has a malformed one). */
export function conditionProblem(c: ReportQueryCondition): boolean {
  if (c.op === 'isNull' || c.op === 'isNotNull') return false;
  const v = c.value as unknown;
  const given = (x: unknown) => (x && typeof x === 'object' && 'param' in (x as object) ? !!(x as { param: string }).param : x !== undefined && x !== null && String(x) !== '');
  if (c.op === 'between') return !Array.isArray(v) || v.length !== 2 || !v.every(given);
  if (c.op === 'inRange') return !(v && typeof v === 'object' && !Array.isArray(v) && given(v));
  if (c.op === 'in' || c.op === 'notIn') return Array.isArray(v) ? v.length === 0 : !given(v);
  return !given(v);
}

/** Text typed for a condition value as the model holds it: numbers and booleans typed, lists by commas. */
export function parseLiteral(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (/^-?(\d+\.?\d*|\.\d+)$/.test(trimmed) && Number.isSafeInteger(Number(trimmed)) === Number.isInteger(Number(trimmed))) return Number(trimmed);
  return text;
}
export const literalText = (value: unknown): string => (value === undefined || value === null ? '' : typeof value === 'object' ? '' : String(value));

/** `a, b, 3` as a list of typed values. */
export const parseList = (text: string): unknown[] => text.split(',').map(s => s.trim()).filter(Boolean).map(parseLiteral);

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** The report's parameters as `p`, `p.from`/`p.to` for date ranges: the names a builder condition can refer to. */
export function parameterRefs(parameters: ReportParameter[]): { ref: string; range: boolean }[] {
  return parameters.flatMap(p => (p.type === 'dateRange' ? [{ ref: p.key, range: true }, { ref: `${p.key}.from`, range: false }, { ref: `${p.key}.to`, range: false }] : [{ ref: p.key, range: false }]));
}

/** The names a query dataset can use as `@name` (a dateRange as `<key>_from` and `<key>_to`). */
export function sqlParameterNames(parameters: ReportParameter[]): string[] {
  return parameters.flatMap(p => (p.type === 'dateRange' ? [`${p.key}_from`, `${p.key}_to`] : [p.key]));
}

/** A literal as SQL text, for turning a compiled builder query (with bound literals) into a plain query. */
export function sqlLiteral(value: unknown, dialect?: string): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return dialect === 'postgres' ? String(value) : value ? '1' : '0';
  return `'${String(value).replace(/'/g, "''")}'`;
}

/**
 * "Convert to SQL": the compiled query with each literal the server bound (`@p0`, `@p1`, …) written into the text; the
 * names of report parameters (`@range_from`) stay as the query's own parameters.
 */
export function inlineLiterals(sql: string, bound: unknown, dialect?: string): string {
  const values = bound && typeof bound === 'object' && !Array.isArray(bound) ? (bound as Record<string, unknown>) : {};
  return sql.replace(/@([A-Za-z_]\w*)/g, (match, name: string) => {
    if (!(name in values)) return match;
    const v = values[name];
    if (v && typeof v === 'object' && !Array.isArray(v)) return match;
    if (Array.isArray(v)) return v.map(x => sqlLiteral(x, dialect)).join(', ');
    return sqlLiteral(v, dialect);
  });
}

/** Chart defaults when the kind changes (a donut has one series; the others need an x). */
export function withChartKind(chart: ReportChartDef, kind: ReportChartDef['kind']): ReportChartDef {
  const next: ReportChartDef = { ...chart, kind };
  if (kind === 'donut') next.series = next.series.slice(0, 1);
  if (kind !== 'bar') delete next.horizontal;
  if (kind !== 'bar' && kind !== 'area' && kind !== 'combo') delete next.stacked;
  if (kind !== 'combo') next.series = next.series.map(s => ({ ...s, kind: undefined, axis: undefined }));
  return next;
}

// ---------------------------------------------------------------------------------------------------------------
// Schedules

export const CRON_PRESETS = ['daily', 'weekly', 'monthly', 'custom'] as const;
export type CronPreset = (typeof CRON_PRESETS)[number];

export interface CronParts {
  preset: CronPreset;
  /** HH:mm */
  time: string;
  /** 0-6, Sunday = 0 */
  weekday: number;
  /** 1-28 */
  day: number;
  custom: string;
}

export function cronFromParts(p: CronParts): string {
  const [hh, mm] = p.time.split(':').map(Number);
  const m = Number.isFinite(mm) ? mm : 0;
  const h = Number.isFinite(hh) ? hh : 0;
  switch (p.preset) {
    case 'daily':
      return `${m} ${h} * * *`;
    case 'weekly':
      return `${m} ${h} * * ${p.weekday}`;
    case 'monthly':
      return `${m} ${h} ${p.day} * *`;
    default:
      return p.custom.trim();
  }
}

/** The preset a cron expression is one of (or custom). */
export function partsFromCron(cron: string): CronParts {
  const base: CronParts = { preset: 'custom', time: '08:00', weekday: 1, day: 1, custom: cron };
  const m = /^(\d{1,2}) (\d{1,2}) (\*|\d{1,2}) \* (\*|\d)$/.exec(cron.trim());
  if (!m) return base;
  const time = `${m[2].padStart(2, '0')}:${m[1].padStart(2, '0')}`;
  if (m[3] === '*' && m[4] === '*') return { ...base, preset: 'daily', time };
  if (m[3] === '*') return { ...base, preset: 'weekly', time, weekday: Number(m[4]) };
  if (m[4] === '*') return { ...base, preset: 'monthly', time, day: Number(m[3]) };
  return base;
}

const CRON_FIELD = /^(\*|\d+)([-/,]\d+)*(\/\d+)?$|^\*\/\d+$|^[\d,\-/*]+$/;
/** Five space-separated fields of digits, `*`, `,`, `-` and `/`. */
export const isCron = (cron: string): boolean => {
  const fields = cron.trim().split(/\s+/);
  return fields.length === 5 && fields.every(f => CRON_FIELD.test(f));
};

export function scheduleInputFrom(s: Schedule): ScheduleInput {
  const { name, cron, timeZone, params, formats, delivery, enabled } = s;
  return { name, cron, timeZone, params, formats, delivery, enabled };
}

/** The time zones to pick from: the browser's list when it has one, else the common ones. */
export function timeZones(): string[] {
  const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone');
  const list = supported && supported.length > 0 ? [...supported] : ['Europe/Chisinau', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Asia/Tokyo'];
  return list.includes('UTC') ? list : ['UTC', ...list];
}

export const browserTimeZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

// ---------------------------------------------------------------------------------------------------------------
// Pinned blocks (the Overview card)

export interface Pin {
  reportId: string;
  blockId: string;
  /** The parameter values (a request's `params`) the block was pinned with. */
  params: Record<string, unknown>;
}

const PIN_KEY = (user: string) => `qcli.reports.pins.${user}`;

export function readPins(user: string): Pin[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PIN_KEY(user)) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((p): p is Pin => !!p && typeof p.reportId === 'string' && typeof p.blockId === 'string') : [];
  } catch {
    return [];
  }
}

export function writePins(user: string, pins: Pin[]): void {
  try {
    localStorage.setItem(PIN_KEY(user), JSON.stringify(pins));
    window.dispatchEvent(new Event('qcli-reports-pins'));
  } catch {
    // storage blocked: the pins stay unsaved
  }
}

export const isPinned = (pins: Pin[], reportId: string, blockId: string) => pins.some(p => p.reportId === reportId && p.blockId === blockId);

export function togglePin(pins: Pin[], pin: Pin): Pin[] {
  return isPinned(pins, pin.reportId, pin.blockId) ? pins.filter(p => !(p.reportId === pin.reportId && p.blockId === pin.blockId)) : [...pins, pin];
}

// ---------------------------------------------------------------------------------------------------------------
// Builder helpers

/** The output column names of a visual query (what the server names them: `as`, else the column, else `<aggregate>_<column>`). */
export function outputNames(model: ReportQueryModel): string[] {
  return model.columns
    .filter(c => c.column)
    .map(c => {
      if (c.column === '*') return c.as?.trim() || (c.aggregate ?? 'count');
      const name = c.column.split('.').pop()!;
      return c.as?.trim() || (c.aggregate ? `${c.aggregate}_${name}` : name);
    });
}

/** `table` or `schema.table` as one picker value. */
export const tableKey = (t: { table: string; schema?: string }) => (t.schema ? `${t.schema}.${t.table}` : t.table);
export function splitTable(name: string): { table: string; schema?: string } {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? { schema: name.slice(0, dot), table: name.slice(dot + 1) } : { table: name };
}

/** A model for a table: its alias is `t0`; every column of the model is written `alias.column`. */
export function emptyModel(table = ''): ReportQueryModel {
  return { from: { ...splitTable(table), alias: 't0' }, columns: [] };
}

/** The next free table alias of a model (`t1`, `t2`, …). */
export function nextAlias(model: ReportQueryModel): string {
  const used = new Set([model.from.alias, ...(model.joins ?? []).map(j => j.alias)]);
  let n = 1;
  while (used.has(`t${n}`)) n++;
  return `t${n}`;
}

/** What a source is called: its title when the (admin) sources list has it, else its id (the report's own `originTitle` comes first). */
export const sourceTitle = (id: string, sources: DefinitionSource[] | null | undefined, originTitle?: string) => originTitle || sources?.find(s => s.id === id)?.title || id;
