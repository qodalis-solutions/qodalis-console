// The parameters panel: one compact line per parameter the query text uses (name, type, a value control fitting the type).
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Badge, ButtonGroup, Select, Tooltip } from '@qodalis/console-kit';
import { useI18n } from '../i18n';
import {
  ITEM_TYPES, PANEL_VIEWS, PARAMETER_TYPES, inferParameterType, isMissing, listItems, parameterProblems, parameterSummaryValue, rowOf,
  type PanelView, type ParameterRow, type ParameterType, type QueryParameter,
} from '../parameters';

/** The reader's time zone as shown in the tooltip of a date-and-time value ("Europe/Bucharest"). */
const localZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

const FIELD = 'w-full min-w-0 px-2 py-1 text-xs font-mono bg-field border border-field-border rounded-lg text-text placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary aria-[invalid=true]:border-error data-[missing=true]:border-warning';
const RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const FIRST_CONTROL = 'input, button, [role=combobox]';

interface ValueProps {
  row: ParameterRow;
  label: string;
  missing: boolean;
  invalid: boolean;
  describedBy: string | undefined;
  onChange: (patch: Partial<ParameterRow>) => void;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
}

/** The value control of a row, fitting its type. */
function ParameterValue({ row, label, missing, invalid, describedBy, onChange, onKeyDown }: ValueProps) {
  const { t } = useI18n();
  const aria = { 'aria-label': label, 'aria-invalid': invalid || missing || undefined, 'aria-describedby': describedBy, 'data-missing': missing || undefined } as const;
  const hintText = missing ? t('dataExplorer.parameterRequired') : '';
  const hint = (text: string, warn = false) => text && (
    <span aria-hidden className={`pointer-events-none absolute inset-y-0 right-2 flex items-center text-[10px] ${warn ? 'text-warning' : 'text-subtle'}`}>{text}</span>
  );
  switch (row.type) {
    case 'boolean': {
      const on = row.value === 'true';
      return (
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={label}
          onClick={() => onChange({ value: on ? 'false' : 'true' })}
          onKeyDown={onKeyDown}
          className={`inline-flex items-center gap-2 rounded-full text-xs font-mono text-text ${RING}`}
        >
          <span aria-hidden className={`relative h-5 w-9 rounded-full border transition-colors ${on ? 'bg-primary border-primary' : 'bg-control border-field-border'}`}>
            <span className={`absolute top-0.5 h-3.5 w-3.5 rounded-full bg-on-primary shadow transition-all ${on ? 'left-[1.1rem]' : 'left-0.5 bg-muted'}`} />
          </span>
          {on ? 'true' : 'false'}
        </button>
      );
    }
    case 'null':
      return <span className="text-xs font-mono text-subtle select-none" title={t('dataExplorer.nullHint')}>NULL</span>;
    case 'list': {
      const text = row.value || (row.items ?? []).join(', ');
      return (
        <>
          <div className="relative flex-1 min-w-[6rem]">
            <input {...aria} placeholder={t('dataExplorer.listPlaceholder')} value={text} onChange={e => onChange({ value: e.target.value, items: listItems(e.target.value) })} onKeyDown={onKeyDown} className={`${FIELD} ${missing ? 'pr-16' : ''}`} />
            {hint(hintText, true)}
          </div>
          <Select
            label={t('dataExplorer.parameterItemType')}
            size="sm"
            width="auto"
            options={ITEM_TYPES.map(type => ({ value: type, label: t(`dataExplorer.ptype_${type}`) }))}
            value={row.itemType ?? 'text'}
            onChange={itemType => onChange({ itemType })}
          />
        </>
      );
    }
    case 'date':
      return (
        <div className="relative flex-1 min-w-[8rem]">
          <input type="date" {...aria} value={row.value} onChange={e => onChange({ value: e.target.value })} onKeyDown={onKeyDown} className={FIELD} />
        </div>
      );
    case 'datetime':
      return (
        <div className="relative flex-1 min-w-[10rem]">
          <input type="datetime-local" {...aria} title={t('dataExplorer.timeZone', { zone: localZone() })} value={row.value} onChange={e => onChange({ value: e.target.value })} onKeyDown={onKeyDown} className={FIELD} />
        </div>
      );
    default: {
      // auto, text, number, integer: a text field; auto says what it makes of the text
      const inferred = row.type === 'auto' ? inferParameterType(row.value) : undefined;
      const shown = missing ? hintText : inferred ? t(`dataExplorer.inferred_${inferred}`) : '';
      return (
        <div className="relative flex-1 min-w-[6rem]">
          <input
            {...aria}
            inputMode={row.type === 'integer' ? 'numeric' : row.type === 'number' ? 'decimal' : undefined}
            value={row.value}
            onChange={e => onChange({ value: e.target.value, ...(row.type === 'text' ? { empty: row.empty && e.target.value === '' } : {}) })}
            onKeyDown={onKeyDown}
            className={`${FIELD} ${shown ? 'pr-16' : ''}`}
          />
          {hint(shown, missing)}
        </div>
      );
    }
  }
}

const Chevron = ({ open }: { open: boolean }) => (
  <svg aria-hidden viewBox="0 0 16 16" width="12" height="12" className={`shrink-0 text-muted transition-transform ${open ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 3.5 10.5 8 6 12.5" />
  </svg>
);

export interface ParametersPanelProps {
  /** The parameters of the query text, in order of first appearance. */
  parameters: readonly QueryParameter[];
  /** The tab's rows (the ones for names the text no longer uses are not shown). */
  rows: readonly ParameterRow[];
  onPatch: (name: string, patch: Partial<ParameterRow>) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What the server said about a parameter's value (`invalid_parameter`), by name: shown at the field until the value changes. */
  serverProblems?: Readonly<Record<string, string>>;
  /** Moves the focus to the value field of the named parameter (a new request object each time). */
  focusRequest?: { name: string } | null;
  /** `side`: a column beside the editor; `stacked`: a band under it (rows side by side when there is room). */
  layout: 'side' | 'stacked';
  /** Enter in a value field. */
  onRun: () => void;
  /** Escape in a value field. */
  onEscape: () => void;
  /** A click on a parameter's name. */
  onSelectName: (parameter: QueryParameter) => void;
  /** The view shown: the form, the JSON document or the preview of what is sent. */
  view: PanelView;
  onViewChange: (view: PanelView) => void;
  /** The bodies of the Raw and Preview views. */
  rawView: ReactNode;
  previewView: ReactNode;
  /** Shown when the text has no parameter: what to write, an example and a button that inserts one. */
  emptyExample: string;
  onInsert: () => void;
}

/**
 * The collapsible "Parameters" panel of a SQL source: a line per `:name` / `@name` of the query text, each with a type and a
 * value control fitting it. Rows follow the text; a name that leaves it takes its row away (the tab remembers the value).
 */
export function ParametersPanel({ parameters, rows, serverProblems, onPatch, open, onOpenChange, focusRequest, layout, onRun, onEscape, onSelectName, view, onViewChange, rawView, previewView, emptyExample, onInsert }: ParametersPanelProps) {
  const { t } = useI18n();
  const baseId = useId();
  const root = useRef<HTMLElement>(null);
  const shown = parameters.map(p => ({ p, row: { ...rowOf(rows, p.name), name: p.name } }));
  const problems = parameterProblems(rows, parameters.map(p => p.name));
  const empty = parameters.length === 0;
  const missingCount = shown.filter(({ row }) => isMissing(row)).length;

  useEffect(() => {
    if (!focusRequest || !open) return;
    const wrapper = [...(root.current?.querySelectorAll<HTMLElement>('[data-param-value]') ?? [])].find(el => el.dataset.paramValue === focusRequest.name);
    wrapper?.querySelector<HTMLElement>(FIRST_CONTROL)?.focus();
  }, [focusRequest, open]);

  const changeType = (row: ParameterRow, type: ParameterType) => {
    const text = ['auto', 'text', 'number', 'integer'];
    onPatch(row.name, {
      type,
      value: type === 'boolean' ? 'false' : text.includes(row.type) && text.includes(type) ? row.value : '',
      items: type === 'list' ? row.items ?? [] : row.items,
      itemType: type === 'list' ? row.itemType ?? 'text' : row.itemType,
      empty: type === 'text' ? row.empty : undefined,
    });
  };

  // Enter runs, Escape goes back to the editor, Tab goes to the next value (not through the type selects)
  const keyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && e.currentTarget.getAttribute('role') !== 'switch') {
      e.preventDefault();
      onRun();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onEscape();
    } else if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const wrappers = [...(root.current?.querySelectorAll<HTMLElement>('[data-param-value]') ?? [])];
      const at = wrappers.findIndex(w => w.contains(e.currentTarget));
      const next = wrappers[at + 1]?.querySelector<HTMLElement>(FIRST_CONTROL);
      if (at >= 0 && next) {
        e.preventDefault();
        next.focus();
      }
    }
  };

  // Names and type pickers take the same width in every row, so the value fields start at the same place
  const nameChars = Math.min(14, Math.max(...shown.map(({ p }) => p.prefix.length + p.name.length), 3));
  const typeRem = Math.max(...shown.map(({ row }) => t(`dataExplorer.ptype_${row.type}`).length), 4) * 0.55 + 2.4;
  const summary = shown.map(({ row }, i) => {
    const missing = isMissing(row);
    return (
      <span key={row.name} className={missing ? 'text-warning' : undefined}>
        {i > 0 && <span aria-hidden className="text-subtle"> · </span>}
        {row.name} = {missing ? '?' : parameterSummaryValue(row)}
      </span>
    );
  });

  return (
    <section ref={root} aria-label={t('dataExplorer.parameters')} className={`border border-border rounded-lg flex flex-col min-h-0 min-w-0 overflow-hidden ${layout === 'side' ? 'h-full' : 'max-h-full'}`}>
      <div className="shrink-0 flex items-center gap-1 pr-2">
        <button
          type="button"
          onClick={() => onOpenChange(!open)}
          aria-expanded={open}
          className={`flex-1 min-w-0 flex items-center gap-2 px-3 py-1.5 text-xs text-text text-left rounded-lg ${RING}`}
        >
          <Chevron open={open} />
          <span className="font-medium shrink-0">{t('dataExplorer.parameters')}</span>
          {!empty && <Badge variant={missingCount > 0 ? 'warning' : 'neutral'}>{parameters.length}</Badge>}
          {!open && !empty && <span className="min-w-0 flex-1 truncate font-mono text-muted" title={shown.map(({ row }) => `${row.name} = ${isMissing(row) ? '?' : parameterSummaryValue(row)}`).join(' · ')}>{summary}</span>}
        </button>
        <Tooltip content={() => <p className="max-w-[18rem] text-xs text-text whitespace-normal">{t('dataExplorer.parametersHint')}</p>}>
          {describedBy => (
            <button type="button" aria-label={t('dataExplorer.parametersAbout')} aria-describedby={describedBy} className={`shrink-0 w-5 h-5 inline-flex items-center justify-center rounded-full border border-border text-[10px] font-serif italic text-muted hover:text-text ${RING}`}>
              i
            </button>
          )}
        </Tooltip>
      </div>
      {open && empty && (
        <div className="px-3 pb-3 space-y-2 min-h-0 overflow-y-auto">
          <p className="text-xs text-muted">{t('dataExplorer.parametersEmpty')}</p>
          <p className="text-[11px] text-subtle">{t('dataExplorer.parametersExample')}</p>
          <pre className="px-2 py-1 text-xs font-mono bg-field border border-field-border rounded-lg text-text overflow-x-auto">{emptyExample}</pre>
          <button type="button" onClick={onInsert} className={`px-3 py-1.5 text-xs bg-control hover:bg-control-hover text-text rounded-lg transition-colors ${RING}`}>{t('dataExplorer.parametersInsert')}</button>
        </div>
      )}
      {open && !empty && (
        <div className="shrink-0 px-3 pb-2">
          <ButtonGroup
            label={t('dataExplorer.parametersView')}
            labels="always"
            items={PANEL_VIEWS.map(v => ({ key: v, label: t(`dataExplorer.view${v === 'form' ? 'Form' : v === 'raw' ? 'Raw' : 'Preview'}` as const), pressed: view === v, onClick: () => onViewChange(v) }))}
          />
        </div>
      )}
      {open && !empty && view === 'raw' && rawView}
      {open && !empty && view === 'preview' && previewView}
      {open && !empty && view === 'form' && (
        <div className={`px-3 pb-3 min-h-0 overflow-y-auto grid gap-x-4 gap-y-2.5 content-start ${layout === 'stacked' ? 'grid-cols-[repeat(auto-fill,minmax(min(21rem,100%),1fr))]' : ''}`}>
          {shown.map(({ p, row }) => {
            const missing = isMissing(row);
            const problem = problems.find(x => x.name === row.name);
            const serverProblem = problem ? undefined : serverProblems?.[row.name];
            const errorId = `${baseId}-${row.name}-error`;
            const missingId = `${baseId}-${row.name}-missing`;
            const describedBy = problem || serverProblem ? errorId : missing ? missingId : undefined;
            const wide = row.type === 'list' || row.type === 'datetime';
            return (
              <div key={row.name} data-param-row={row.name} className={`relative border-l-2 pl-2 min-w-0 ${missing ? 'border-warning' : 'border-transparent'}`}>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={t('dataExplorer.parameterShow', { name: `${p.prefix}${p.name}` })}
                    title={t('dataExplorer.parameterShow', { name: `${p.prefix}${p.name}` })}
                    onClick={() => onSelectName(p)}
                    style={{ width: `calc(${nameChars}ch + 0.5rem)` }}
                    className={`shrink-0 truncate text-left px-1 rounded text-xs font-mono text-accent hover:underline ${RING}`}
                  >
                    {p.prefix}{p.name}
                  </button>
                  <span style={{ width: `${typeRem}rem` }} className="shrink-0 [&_[data-select-root]]:!w-full [&_[role=combobox]]:!w-full">
                    <Select
                      label={`${t('dataExplorer.parameterType')}: ${row.name}`}
                      size="sm"
                      width="auto"
                      options={PARAMETER_TYPES.map(type => ({ value: type, label: t(`dataExplorer.ptype_${type}`) }))}
                      value={row.type}
                      onChange={type => changeType(row, type)}
                    />
                  </span>
                  <span data-param-value={row.name} className={`flex items-center gap-1.5 min-w-0 flex-1 ${wide ? 'basis-full order-last' : ''}`}>
                    <ParameterValue row={row} label={row.name} missing={missing} invalid={!!problem || !!serverProblem} describedBy={describedBy} onChange={patch => onPatch(row.name, patch)} onKeyDown={keyDown} />
                  </span>
                </div>
                {missing && <span id={missingId} className="sr-only">{t('dataExplorer.parameterNeedsValue')}</span>}
                {row.type === 'text' && row.value === '' && (
                  <label className="mt-1 ml-1 inline-flex items-center gap-1.5 text-[11px] text-muted cursor-pointer">
                    <input type="checkbox" checked={row.empty === true} onChange={e => onPatch(row.name, { empty: e.target.checked })} className={`accent-[var(--qcli-primary)] ${RING}`} />
                    {t('dataExplorer.parameterEmptyText')}
                  </label>
                )}
                {(problem || serverProblem) && (
                  <p id={errorId} role="alert" className="mt-0.5 text-xs text-error break-words">
                    {problem ? t(`dataExplorer.${problem.problem}`, { item: problem.item ?? '' }) : serverProblem}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
