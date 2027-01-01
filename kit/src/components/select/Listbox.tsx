import {
  useCallback, useEffect, useId, useMemo, useRef, useState,
  type ClipboardEvent, type FocusEvent, type KeyboardEvent, type MouseEvent, type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useComponentText } from '../componentText';
import {
  firstEnabled, isTypeaheadKey, lastEnabled, nextEnabled, useOverlayRoot, useBodyScrollLock, useDismiss, usePopoverPosition, useTypeahead,
} from '../overlay';
import Spinner from '../Spinner';
import { CreateRow, OptionRow } from './OptionRow';
import { buildEntries, filterEntries, fold, type Entry } from './search';
import { useIsPhone } from './useIsPhone';
import type { BaseProps, SelectOption, SelectSize, SelectWidth } from './types';

const WIDTH: Record<SelectWidth, string> = { responsive: 'w-full sm:w-auto', full: 'w-full', auto: 'w-auto' };

/** The field looks like the kit's text inputs (`INPUT_CLASS`) at `md`, and like the compact filter controls at `sm`. */
const FIELD_SIZE: Record<SelectSize, string> = {
  sm: 'min-h-11 sm:min-h-0 px-2.5 py-1.5 text-xs border-field-border hover:bg-control-hover focus-within:border-primary focus-within:ring-1 focus-within:ring-primary',
  md: 'min-h-11 sm:min-h-0 px-3 py-1.5 text-sm border-field-border focus-within:border-primary focus-within:ring-1 focus-within:ring-primary',
};

const SEARCH_DELAY = 250;
/** Lists with more options than this get a search field. */
const SEARCH_THRESHOLD = 7;
/** Pasted lists of addresses, names or tags: commas, semicolons, line breaks. */
const DEFAULT_SPLIT = /[,;\n\r]+/;

export interface ListboxProps<V extends string> extends BaseProps<V> {
  multiple: boolean;
  selected: readonly V[];
  /** Single: the chosen value. */
  onSelect?: (value: V) => void;
  /** Multiple: the new selection. */
  onSelectMany?: (values: V[]) => void;
  onClear?: () => void;
  maxChips?: number;
  max?: number;
  /** Multiple + creatable: pasted text is split on this and every part is picked or created; `false` turns it off. */
  splitOnPaste?: RegExp | false;
}

type Block<V extends string> =
  | { kind: 'option'; entry: Entry<V>; index: number }
  | { kind: 'group'; gid: number; label: string; items: { entry: Entry<V>; index: number }[] };

function Chevron({ open }: { open: boolean }) {
  return (
    <svg aria-hidden width="10" height="10" viewBox="0 0 10 10" className={`shrink-0 pointer-events-none text-muted motion-safe:transition-transform ${open ? 'rotate-180' : ''}`}>
      <path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Cross({ size = 10 }: { size?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <path d="M2 2l6 6M8 2l-6 6" />
    </svg>
  );
}

const iconButton = 'shrink-0 inline-flex items-center justify-center rounded text-subtle hover:text-text hover:bg-control-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const actionButton = 'px-2 py-1 min-h-9 sm:min-h-0 rounded text-xs text-muted enabled:hover:text-text enabled:hover:bg-control-hover disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

export function Listbox<V extends string>({
  options, label, id, placeholder, searchable, disabled = false, size = 'sm', width = 'responsive', className = '',
  multiple, selected, onSelect, onSelectMany, onClear, maxChips = 2, max, splitOnPaste,
  loading = false, onSearch, onCreate, isCreatable, invalid, 'aria-invalid': ariaInvalid, 'aria-describedby': describedBy, name, onBlur, required,
}: ListboxProps<V>) {
  const overlay = useOverlayRoot();
  const text = useComponentText();
  const phone = useIsPhone();
  const baseId = useId();
  const listId = `${baseId}-list`;
  const triggerId = id ?? `${baseId}-trigger`;
  const optionId = (i: number) => `${baseId}-o${i}`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [query, setQuery] = useState('');
  const [field, setField] = useState<HTMLDivElement | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const searchSent = useRef(false);
  const typeahead = useTypeahead();
  const remote = !!onSearch;
  const withSearch = searchable ?? (remote || !!onCreate || optionCount(options) > SEARCH_THRESHOLD);
  const splitter = splitOnPaste === undefined ? (onCreate ? DEFAULT_SPLIT : null) : splitOnPaste || null;
  const keysId = `${baseId}-keys`;

  const entries = useMemo(() => buildEntries(options), [options]);
  const selectedSet = useMemo(() => new Set<string>(selected), [selected]);
  const maxReached = max !== undefined && selected.length >= max;
  const isDisabled = useCallback(
    (o: SelectOption<V>) => !!o.disabled || (maxReached && !selectedSet.has(o.value)),
    [maxReached, selectedSet],
  );

  const folded = fold(query.trim());
  const shown = useMemo(() => (remote ? entries : filterEntries(entries, folded)), [entries, folded, remote]);
  const canCreate = (raw: string, f: string) => !!onCreate && raw.trim() !== '' && !entries.some(e => fold(e.option.label.trim()) === f) && (!isCreatable || isCreatable(raw.trim()));
  const hasCreate = canCreate(query, folded);
  const navCount = shown.length + (hasCreate ? 1 : 0);
  const flags = useMemo(
    () => [...shown.map(e => isDisabled(e.option)), ...(hasCreate ? [maxReached] : [])],
    [shown, isDisabled, hasCreate, maxReached],
  );
  const blocks = useMemo(() => {
    const out: Block<V>[] = [];
    shown.forEach((entry, index) => {
      if (entry.gid < 0) { out.push({ kind: 'option', entry, index }); return; }
      const last = out[out.length - 1];
      if (last?.kind === 'group' && last.gid === entry.gid) last.items.push({ entry, index });
      else out.push({ kind: 'group', gid: entry.gid, label: entry.group ?? '', items: [{ entry, index }] });
    });
    return out;
  }, [shown]);

  const byValue = useMemo(() => new Map(entries.map(e => [e.option.value, e.option] as const)), [entries]);
  // A selected value no option has (a created one, an option not loaded yet) still shows, with its raw value
  const selectedOptions = useMemo<SelectOption<V>[]>(() => {
    const known = entries.filter(e => selectedSet.has(e.option.value)).map(e => e.option);
    const knownValues = new Set<string>(known.map(o => o.value));
    const extra = selected.filter(v => !byValue.has(v) && !knownValues.has(v)).map(v => ({ value: v, label: v }));
    if (multiple) return [...known, ...extra];
    return selected.length ? [byValue.get(selected[0]) ?? { value: selected[0], label: selected[0] }] : [];
  }, [entries, selected, selectedSet, byValue, multiple]);

  const position = usePopoverPosition(open && !phone, field, panel);
  useBodyScrollLock(open && phone);

  const flushSearch = () => {
    clearTimeout(searchTimer.current);
    if (searchSent.current) {
      searchSent.current = false;
      onSearch?.('');
    }
  };
  useEffect(() => () => clearTimeout(searchTimer.current), []);

  const close = (focusTrigger = true) => {
    setOpen(false);
    setQuery('');
    flushSearch();
    if (focusTrigger) trigger.current?.focus();
  };
  useDismiss(open, () => [field, panel.current], () => close(false), () => !phone && close(false));

  function openAt(index?: number) {
    if (disabled) return;
    const all = entries.map(e => !!e.option.disabled);
    const current = entries.findIndex(e => selectedSet.has(e.option.value) && !e.option.disabled);
    setQuery('');
    setActive(index ?? (current >= 0 ? current : firstEnabled(all)));
    setOpen(true);
  }

  // The search field takes focus when the list opens
  useEffect(() => {
    if (open && withSearch) search.current?.focus();
  }, [open, withSearch]);

  // Server-side results arrived for typed text
  const [seenEntries, setSeenEntries] = useState(entries);
  if (seenEntries !== entries) {
    setSeenEntries(entries);
    if (open && remote && query.trim()) setActive(startAt(entries, query));
  }

  // The active option stays in view
  useEffect(() => {
    if (!open || active < 0) return;
    document.getElementById(`${baseId}-o${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active, baseId]);

  function toggle(value: V) {
    if (!multiple) { onSelect?.(value); return; }
    const next = selectedSet.has(value) ? selected.filter(v => v !== value) : [...selected, value];
    onSelectMany?.(next);
  }

  function removeLast() {
    const removable = selectedOptions.filter(o => !o.disabled);
    const last = removable[removable.length - 1];
    if (last) onSelectMany?.(selected.filter(v => v !== last.value));
  }

  function create() {
    const created = onCreate?.(query.trim());
    if (typeof created === 'string' && !(multiple && selectedSet.has(created))) toggle(created as V);
    if (multiple) {
      setQuery('');
      flushSearch();
    } else {
      close();
    }
  }

  const choose = (index: number) => {
    if (index === shown.length && hasCreate) {
      if (!maxReached) create();
      return;
    }
    const entry = shown[index];
    if (!entry || isDisabled(entry.option)) return;
    toggle(entry.option.value);
    if (!multiple) close();
  };
  const hover = useCallback((i: number) => setActive(i), []);
  const chooseRef = useRef(choose);
  useEffect(() => { chooseRef.current = choose; });
  const chooseStable = useCallback((i: number) => chooseRef.current(i), []);

  function pickable(): V[] {
    return shown.filter(e => !isDisabled(e.option) && !selectedSet.has(e.option.value)).map(e => e.option.value);
  }
  function selectAll() {
    const room = max === undefined ? Infinity : Math.max(0, max - selected.length);
    onSelectMany?.([...selected, ...pickable().slice(0, room)]);
  }
  function selectNone() {
    const clearable = new Set(shown.filter(e => !e.option.disabled).map(e => e.option.value));
    onSelectMany?.(selected.filter(v => (folded || remote ? !clearable.has(v) : byValue.get(v)?.disabled === true)));
  }

  // Pasting `a, b; c` picks or creates one value per part: existing options match by label or value, duplicates and empties are dropped
  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    if (!multiple || !onCreate || !splitter) return;
    const pasted = e.clipboardData.getData('text');
    const parts = pasted.split(new RegExp(splitter.source, splitter.flags.replace(/[gy]/g, '')));
    if (parts.length < 2) return;
    e.preventDefault();
    const next = [...selected];
    const have = new Set<string>(next);
    const seen = new Set<string>();
    for (const raw of parts) {
      const part = raw.trim();
      const f = fold(part);
      if (!part || seen.has(f)) continue;
      seen.add(f);
      if (max !== undefined && next.length >= max) break;
      const existing = entries.find(en => !en.option.disabled && (fold(en.option.label.trim()) === f || fold(en.option.value) === f));
      let value: string | void = undefined;
      if (existing) value = existing.option.value;
      else if (!isCreatable || isCreatable(part)) value = onCreate(part);
      if (typeof value === 'string' && !have.has(value)) { have.add(value); next.push(value as V); }
    }
    onSelectMany?.(next);
    setQuery('');
    flushSearch();
  }

  // Where the highlight starts for typed text: a creatable list with server-side results has not got the results of this
  // text yet, so Enter adds the text unless an option is named like it; otherwise the first enabled option
  function startAt(list: Entry<V>[], q: string): number {
    const f = fold(q.trim());
    const addRow = canCreate(q, f);
    if (remote && addRow) {
      const exact = list.findIndex(e => !isDisabled(e.option) && (fold(e.option.label.trim()) === f || fold(e.option.value) === f));
      return exact >= 0 ? exact : list.length;
    }
    const first = firstEnabled(list.map(e => isDisabled(e.option)));
    return first >= 0 ? first : addRow ? list.length : -1;
  }

  function changeQuery(q: string) {
    setQuery(q);
    const f = fold(q.trim());
    setActive(startAt(remote ? entries : filterEntries(entries, f), q));
    if (onSearch) {
      clearTimeout(searchTimer.current);
      searchTimer.current = setTimeout(() => {
        searchSent.current = q !== '';
        onSearch(q.trim());
      }, SEARCH_DELAY);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    const inSearch = e.currentTarget === search.current;
    // Select none from the keyboard (Select all is Ctrl/Cmd+A while the list is open)
    if (multiple && !disabled && (e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      selectNone();
      return;
    }
    if (e.key === 'Backspace' && multiple && !disabled && (inSearch ? query === '' : true)) {
      e.preventDefault();
      removeLast();
      return;
    }
    if (!open) {
      const all = entries.map(en => !!en.option.disabled);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openAt();
      } else if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        openAt(e.key === 'Home' ? firstEnabled(all) : lastEnabled(all));
      } else if (isTypeaheadKey(e) && !disabled) {
        // Like a native select: typing picks the matching option without opening the list
        const current = entries.findIndex(en => selectedSet.has(en.option.value));
        const next = typeahead(e.key, entries.map(en => en.option.label), all, current);
        if (next !== current && next >= 0) {
          if (multiple) openAt(next);
          else onSelect?.(entries[next].option.value);
        }
      }
      return;
    }
    if (multiple && !inSearch && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      selectAll();
      return;
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActive(a => (a < 0 ? firstEnabled(flags) : nextEnabled(flags, a, 1)));
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (e.altKey) { if (!multiple) choose(active); close(); break; }
        setActive(a => (a < 0 ? lastEnabled(flags) : nextEnabled(flags, a, -1)));
        break;
      case 'Home':
      case 'End':
        if (inSearch && !e.ctrlKey) break;
        e.preventDefault();
        setActive(e.key === 'Home' ? firstEnabled(flags) : lastEnabled(flags));
        break;
      case 'PageDown':
      case 'PageUp': {
        e.preventDefault();
        let next = active;
        for (let n = 0; n < 10; n++) next = nextEnabled(flags, next, e.key === 'PageDown' ? 1 : -1);
        setActive(next);
        break;
      }
      case 'Enter':
        e.preventDefault();
        choose(active);
        break;
      case ' ':
        if (inSearch) break;
        e.preventDefault();
        choose(active);
        break;
      case 'Escape':
        // Handled here: a dialog around the select stays open. The search text goes first.
        e.preventDefault();
        e.stopPropagation();
        if (query !== '') changeQuery('');
        else close();
        break;
      case 'Tab':
        if (inSearch) {
          e.preventDefault();
          close();
        } else {
          close(false);
        }
        break;
      default:
        if (!inSearch && isTypeaheadKey(e)) setActive(a => typeahead(e.key, shown.map(s => s.option.label), flags, a));
    }
  }

  function onFieldClick(e: MouseEvent<HTMLDivElement>) {
    if (disabled) return;
    const button = (e.target as Element).closest('button');
    if (button && button !== trigger.current) return;
    trigger.current?.focus();
    if (open) close();
    else openAt();
  }

  // Focus left the field and the list: close, then tell the owner (a form marks the field as touched)
  function onFocusOut(e: FocusEvent<HTMLElement>) {
    const next = e.relatedTarget as Node | null;
    if (next && (field?.contains(next) || panel.current?.contains(next))) return;
    if (open) close(false);
    onBlur?.();
  }

  const hasValue = selectedOptions.length > 0;
  const showClear = !!onClear && hasValue && !disabled;
  const single = selectedOptions[0];
  const chips = multiple ? selectedOptions.slice(0, maxChips) : [];
  const overflow = multiple ? selectedOptions.length - chips.length : 0;
  const isInvalid = ariaInvalid !== undefined ? ariaInvalid : invalid;
  const bad = isInvalid === true || isInvalid === 'true';
  const q = folded;
  const activeId = open && active >= 0 && active < navCount ? optionId(active) : undefined;

  const renderOption = (entry: Entry<V>, index: number) => (
    <OptionRow
      key={`o${index}`}
      id={optionId(index)}
      option={entry.option}
      index={index}
      active={index === active}
      selected={selectedSet.has(entry.option.value)}
      disabled={flags[index]}
      multiple={multiple}
      q={q}
      onHover={hover}
      onChoose={chooseStable}
    />
  );

  const listBody: ReactNode = (
    <>
      <div
        id={listId}
        role="listbox"
        aria-label={label}
        aria-labelledby={label ? undefined : triggerId}
        aria-multiselectable={multiple || undefined}
        tabIndex={-1}
      >
        {blocks.map(b => b.kind === 'option'
          ? renderOption(b.entry, b.index)
          : (
            <div key={`g${b.gid}`} role="group" aria-labelledby={`${baseId}-g${b.gid}`}>
              <div id={`${baseId}-g${b.gid}`} className="sticky top-0 z-10 px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide text-subtle bg-popover">{b.label}</div>
              {b.items.map(it => renderOption(it.entry, it.index))}
            </div>
          ))}
        {hasCreate && (
          <CreateRow
            id={optionId(shown.length)}
            index={shown.length}
            text={text('selectAdd', { text: query.trim() })}
            active={active === shown.length}
            disabled={maxReached}
            onHover={hover}
            onChoose={chooseStable}
          />
        )}
      </div>
      {loading && (
        <div role="status" className="flex items-center gap-2 px-2.5 py-2 text-xs text-subtle">
          <Spinner size={12} />
          {text('selectLoading')}
        </div>
      )}
      {!loading && shown.length === 0 && !hasCreate && <div className="px-2.5 py-2 text-xs text-subtle">{text('selectNoMatches')}</div>}
    </>
  );

  const searchAria = label ? `${label}: ${text('selectSearch')}` : text('selectSearch');
  const panelBody = (
    <>
      {phone && (multiple || label) && (
        <div className="flex items-center justify-between gap-2 px-3 pt-2 shrink-0">
          <span className="min-w-0 truncate text-sm font-medium text-text">{label}</span>
          {multiple && (
            <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => close()} className="shrink-0 px-3 min-h-11 text-sm font-medium text-accent rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
              {text('selectDone')}
            </button>
          )}
        </div>
      )}
      {withSearch && (
        <div className="p-1.5 border-b border-border shrink-0">
          <input
            ref={search}
            type="text"
            role="combobox"
            aria-label={searchAria}
            aria-autocomplete="list"
            aria-expanded
            aria-controls={listId}
            aria-activedescendant={activeId}
            aria-describedby={multiple ? keysId : undefined}
            onPaste={onPaste}
            autoComplete="off"
            placeholder={text('selectSearch')}
            value={query}
            onChange={e => changeQuery(e.target.value)}
            onKeyDown={onKeyDown}
            className="w-full min-h-11 sm:min-h-0 px-2.5 py-1.5 text-base sm:text-xs bg-field border border-field-border rounded-md text-text placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary"
          />
        </div>
      )}
      {multiple && (
        <div className="flex items-center gap-1 px-1.5 py-1 border-b border-border shrink-0">
          <button type="button" tabIndex={-1} disabled={pickable().length === 0 || maxReached} onMouseDown={e => e.preventDefault()} onClick={selectAll} aria-keyshortcuts="Control+A Meta+A" className={actionButton}>{text('selectAll')}</button>
          <button type="button" tabIndex={-1} disabled={selected.length === 0} onMouseDown={e => e.preventDefault()} onClick={selectNone} aria-keyshortcuts="Control+Shift+A Meta+Shift+A" className={actionButton}>{text('selectNone')}</button>
          {maxReached && <span role="status" className="ml-auto text-[11px] text-subtle">{text('selectMax', { max: max as number })}</span>}
        </div>
      )}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-1">{listBody}</div>
    </>
  );

  return (
    <>
      <div
        ref={setField}
        data-select-root
        onClick={onFieldClick}
        onBlur={onFocusOut}
        className={`inline-flex max-w-full items-center gap-1.5 bg-field border rounded-lg text-left text-text transition-colors ${
          open && !bad ? 'border-primary ring-1 ring-primary' : bad ? 'border-error' : ''
        } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'} ${FIELD_SIZE[size]} ${WIDTH[width]} ${className}`}
      >
        {chips.length > 0 && (
          <span className="min-w-0 flex items-center gap-1 overflow-hidden">
            {chips.map(o => (
              <span key={o.value} className="inline-flex items-center gap-1 max-w-[8rem] px-1.5 py-px rounded bg-primary/15 text-accent text-[11px] leading-4">
                {o.icon && <span aria-hidden className="inline-flex shrink-0">{o.icon}</span>}
                <span data-select-value className="truncate" title={o.label}>{o.label}</span>
                {!disabled && !o.disabled && (
                  <button
                    type="button"
                    aria-label={text('selectRemove', { label: o.label })}
                    title={text('selectRemove', { label: o.label })}
                    onClick={() => { onSelectMany?.(selected.filter(v => v !== o.value)); trigger.current?.focus(); }}
                    className={`${iconButton} -mr-0.5 w-5 h-5 sm:w-4 sm:h-4 hover:bg-primary/25`}
                  >
                    <Cross size={8} />
                  </button>
                )}
              </span>
            ))}
          </span>
        )}
        <button
          ref={trigger}
          id={triggerId}
          type="button"
          role="combobox"
          aria-label={label}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open && !withSearch ? activeId : undefined}
          aria-invalid={isInvalid === undefined ? undefined : bad}
          aria-describedby={multiple ? (describedBy ? `${describedBy} ${keysId}` : keysId) : describedBy}
          aria-required={required || undefined}
          disabled={disabled}
          onKeyDown={onKeyDown}
          className="flex-1 min-w-[1.5rem] flex items-center gap-1.5 text-left truncate bg-transparent focus:outline-none disabled:cursor-not-allowed"
        >
          {!hasValue && <span className="truncate text-subtle">{placeholder ?? '—'}</span>}
          {!multiple && single && (
            <>
              {single.icon && <span aria-hidden className="inline-flex shrink-0">{single.icon}</span>}
              <span data-select-value className="truncate" title={single.label}>{single.label}</span>
            </>
          )}
          {multiple && hasValue && (
            <>
              <span className="sr-only">{selectedOptions.map(o => o.label).join(', ')}</span>
              {overflow > 0 && <span className="shrink-0 text-[11px] text-muted tabular-nums">{text('selectMore', { count: overflow })}</span>}
            </>
          )}
        </button>
        {showClear && (
          <button
            type="button"
            aria-label={text('selectClear')}
            title={text('selectClear')}
            onClick={() => { onClear?.(); trigger.current?.focus(); }}
            className={`${iconButton} w-8 h-8 sm:w-5 sm:h-5`}
          >
            <Cross />
          </button>
        )}
        <Chevron open={open} />
        {multiple && <span id={keysId} className="sr-only">{text('selectKeys')}</span>}
        {name && (multiple ? selected : selected.slice(0, 1)).map(v => <input key={v} type="hidden" name={name} value={v} />)}
      </div>
      {open && createPortal(
        <>
          {phone && <div aria-hidden className="fixed inset-0 z-[59] bg-black/40" />}
          <div
            ref={panel}
            data-placement={phone ? 'sheet' : position?.placement}
            onBlur={onFocusOut}
            // Keeps focus in the field or the search field when a header or a scrollbar is pressed
            onMouseDown={e => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); }}
            style={phone ? undefined : position
              ? { left: position.left, top: position.top, minWidth: position.minWidth, maxHeight: position.maxHeight }
              : { left: 0, top: 0, visibility: 'hidden' }}
            className={phone
              ? 'fixed inset-x-0 bottom-0 z-[60] flex flex-col max-h-[70vh] rounded-t-2xl border-t border-border bg-popover shadow-xl overflow-hidden pb-[env(safe-area-inset-bottom)]'
              : 'fixed z-[60] flex flex-col max-w-[min(24rem,calc(100vw-1rem))] rounded-lg border border-border bg-popover shadow-xl overflow-hidden motion-safe:animate-pop-in'}
          >
            {panelBody}
          </div>
        </>,
        overlay,
      )}
    </>
  );
}

function optionCount(items: BaseProps<string>['options']): number {
  let n = 0;
  for (const item of items) n += 'options' in item ? item.options.length : 1;
  return n;
}
