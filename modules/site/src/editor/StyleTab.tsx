import { useId, useState, type ReactNode } from 'react';
import { Select, Switch } from '@qodalis/console-kit';
import type { BlockDefinition, Catalog, ThemeTokens } from '@qodalis/site-engine';
import type { BlockNode } from '../api';
import { useI18n } from '../i18n';
import { ChoiceGroup, type Choice } from './StyleControls';
import StyleMedia from './styleMedia';
import { readSession, writeSession } from './layoutModel';
import { defaultValueOf, deviceOf, effective, groupKeys, layerOf, overriddenKeys, ownValue, pairRows, type Group, type Layer } from './styleModel';
import type { Device } from './model';

/** More than this many values: a select, not a row of buttons (the control column is about 14 rem wide). */
const SEGMENT_MAX = 4;
const SECTIONS_KEY = 'site.editor.style.sections';
const OPEN_BY_DEFAULT: ReadonlySet<Group> = new Set<Group>(['spacing', 'look']);

export interface StyleTabProps {
  siteId: string;
  /** The selected block. */
  block: BlockNode;
  /** Its catalogue entry: `styles` lists the style keys it takes. */
  definition: BlockDefinition;
  /** The device chosen in the top bar: desktop edits `base`, tablet `tablet`, mobile `mobile`. */
  device: Device;
  /** The catalogue's style system (`catalog.styles`): every key with its kind and values. */
  styles: Catalog['styles'];
  /** The site's theme: its colours draw the swatches, its `palette` is offered as `palette:<id>`. */
  theme?: Pick<ThemeTokens, 'colors' | 'palette'>;
  /** Validation messages of the block's style by the path below `style` (`base.paddingTop`). */
  errors?: ReadonlyMap<string, string>;
  /** Sets one key of one layer; `undefined` removes it. */
  onChange: (layer: Layer, key: string, value: string | boolean | undefined) => void;
  /** Removes several keys of one layer in one step (Reset all); without it every key is removed through `onChange`. */
  onResetKeys?: (layer: Layer, keys: string[]) => void;
  disabled?: boolean;
}

const RESET_ICON = (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" />
  </svg>
);

/** The CSS colour that stands for a catalogue colour value in a swatch (the site's palette), `null` for none; undefined when it is not known. */
function swatchFill(key: string, value: string, theme: StyleTabProps['theme']): string | null | undefined {
  if (value === 'none') return null;
  const c = theme?.colors;
  if (!c) return undefined;
  switch (value) {
    case 'default': return /text/i.test(key) ? c.text : /border/i.test(key) ? c.border : c.background;
    case 'surface': return c.surface;
    case 'muted': return c.muted;
    case 'primary': return c.primary;
    case 'onPrimary': return c.primaryText;
    case 'dark': return '#111827';
    case 'light': return '#ffffff';
    case 'gradient': return `linear-gradient(135deg, ${c.primary}, ${c.background})`;
    default: return undefined;
  }
}

/** The sections the person opened or closed in this browser session. */
function readSections(): Record<string, boolean> {
  try {
    const raw = readSession(SECTIONS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

const DEVICE_GLYPH: Record<'desktop' | 'tablet' | 'mobile', ReactNode> = {
  desktop: <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>,
  tablet: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M11 18h2" /></>,
  mobile: <><rect x="7" y="3" width="10" height="18" rx="2" /><path d="M11 18h2" /></>,
};

/** The Style tab of the right panel, built from the engine's catalogue (`catalog.styles` and the block's `definition.styles`). */
export default function StyleTab({ siteId, block, definition, device, styles, theme, errors, onChange, onResetKeys, disabled }: StyleTabProps) {
  const { t } = useI18n();
  const ids = useId();
  const [stored, setStored] = useState<Record<string, boolean>>(readSections);
  const layer = layerOf(device);
  const deviceName = (l: Layer) => t(`site.form.device.${deviceOf(l)}`);
  const text = (key: string, fallback: string, params?: Record<string, string | number>) => {
    const full = `site.canvas.style.${key}`;
    const out = (t as (key: string, params?: Record<string, string | number>) => string)(full, params);
    return out === full ? fallback : out;
  };
  const known = styles?.keys ?? {};
  const wanted = (definition.styles ?? []).filter(key => known[key]);
  const groups = groupKeys(wanted, known);
  const hiddenHere = (key: string) => known[key].baseOnly && layer !== 'base';
  const baseOnlyElsewhere = layer !== 'base' && wanted.some(key => known[key].baseOnly);
  const shownKeys = wanted.filter(key => !hiddenHere(key));
  const overridden = overriddenKeys(block, layer, shownKeys);
  const errorKeyOf = (key: string) => `${layer === 'base' ? 'base' : layer}.${key}`;

  if (groups.length === 0) {
    return (
      <div className="space-y-4" data-testid="style-tab">
        <p role="note" className="rounded-lg border border-dashed border-border bg-control px-3 py-4 text-center text-sm text-muted" data-testid="style-none">{text('none', 'This block has no style options.')}</p>
      </div>
    );
  }

  const resetKeys = (keys: string[]) => {
    if (keys.length === 0) return;
    if (onResetKeys) onResetKeys(layer, keys);
    else keys.forEach(key => onChange(layer, key, undefined));
  };

  const resetButton = (key: string, label: string, kind: 'text' | 'icon') => {
    const name = text('reset', 'Reset {name}', { name: label });
    return (
      <button
        type="button"
        disabled={disabled}
        aria-label={name}
        title={name}
        data-reset={key}
        onClick={() => onChange(layer, key, undefined)}
        className={`${kind === 'text' ? 'rounded px-1 text-[11px] text-primary hover:underline' : 'inline-flex h-5 w-5 items-center justify-center rounded text-muted enabled:hover:bg-control-hover enabled:hover:text-text'} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60`}
      >
        {kind === 'text' ? text('resetShort', 'Reset') : RESET_ICON}
      </button>
    );
  };

  /** The control of one key and what goes with it (note, error), without the label. */
  const renderControl = (key: string, id: string, label: string, options: { pair?: boolean }) => {
    const def = known[key];
    const eff = effective(block, layer, key);
    const labelId = `${id}-label`;
    const message = errors?.get(errorKeyOf(key));
    const errorId = message !== undefined ? `${id}-error` : undefined;
    const inheritedFrom = !eff.own && eff.from ? eff.from : null;
    const muted = !eff.own && eff.value !== undefined;
    const valueLabel = (value: string) => text(`value.${key}.${value}`, value);
    const fallback = defaultValueOf(def);
    const unset = eff.value === undefined;
    const set = (value: string | boolean | undefined) => onChange(layer, key, value);
    let control: ReactNode;
    switch (def.kind) {
      case 'enum': {
        const values = def.values ?? [];
        const own = ownValue(block, layer, key);
        const inherited = typeof eff.value === 'string' && !eff.own ? eff.value : undefined;
        if (options.pair || values.length > SEGMENT_MAX) {
          const shownValue = inherited ?? (unset ? fallback : undefined);
          control = (
            <div className={muted || (unset && fallback) ? 'opacity-70' : undefined} data-select-state={typeof own === 'string' ? 'own' : inherited ? 'inherited' : fallback ? 'default' : 'none'}>
              <Select
                id={id}
                size="sm"
                width="full"
                label={label}
                options={values.map(v => ({ value: v, label: valueLabel(v) }))}
                value={typeof own === 'string' ? own : null}
                disabled={disabled}
                invalid={message !== undefined}
                aria-describedby={errorId}
                placeholder={shownValue ? valueLabel(shownValue) : text('default', 'Default')}
                onChange={v => set(v)}
              />
            </div>
          );
        } else {
          control = (
            <ChoiceGroup
              labelledBy={labelId}
              describedBy={errorId}
              variant="segment"
              choices={values.map(v => ({ value: v, label: valueLabel(v) }))}
              value={typeof own === 'string' ? own : undefined}
              inherited={inherited}
              defaultValue={unset ? fallback : undefined}
              disabled={disabled}
              onChange={set}
            />
          );
        }
        break;
      }
      case 'color': {
        const own = ownValue(block, layer, key);
        const shown = typeof eff.value === 'string' ? eff.value : undefined;
        const values = def.values ?? [];
        const choices: Choice[] = [];
        // A key without a "none" value still gets a swatch that clears it
        if (!values.includes('none')) choices.push({ value: '', label: text('noneSwatch', 'None'), fill: null });
        for (const v of values) choices.push({ value: v, label: valueLabel(v), fill: swatchFill(key, v, theme) });
        if (def.paletteRef) {
          for (const entry of theme?.palette ?? []) choices.push({ value: `palette:${entry.id}`, label: entry.name, fill: entry.light });
          if (shown?.startsWith('palette:') && !choices.some(c => c.value === shown)) {
            choices.push({ value: shown, label: text('missingColor', 'Missing colour: {id}', { id: shown.slice(8) }), missing: true });
          }
        }
        const dflt = unset && fallback && choices.some(c => c.value === fallback) ? fallback : undefined;
        control = (
          <div className="space-y-1">
            <ChoiceGroup
              labelledBy={labelId}
              describedBy={errorId}
              variant="swatch"
              choices={choices}
              value={typeof own === 'string' ? own : undefined}
              inherited={!eff.own ? shown : undefined}
              defaultValue={dflt}
              disabled={disabled}
              onChange={v => set(v === '' ? undefined : v)}
            />
            {shown !== undefined && (
              <p className={`text-[11px] ${muted ? 'text-subtle italic' : 'text-muted'}`}>{choices.find(c => c.value === shown)?.label ?? shown}</p>
            )}
            {shown === undefined && !dflt && <p className="text-[11px] text-muted">{text('default', 'Default')}</p>}
          </div>
        );
        break;
      }
      case 'media': {
        const own = ownValue(block, layer, key);
        control = (
          <StyleMedia
            siteId={siteId}
            id={id}
            label={label}
            value={typeof own === 'string' ? own : null}
            disabled={disabled}
            aria-invalid={message !== undefined ? true : undefined}
            aria-describedby={errorId}
            onChange={v => {
              if (v !== null && def.maxLength !== undefined && [...v].length > def.maxLength) return;
              set(v ?? undefined);
            }}
          />
        );
        break;
      }
      case 'boolean':
        control = (
          <div className={muted ? 'opacity-70' : undefined}>
            <Switch id={id} checked={eff.value === true} disabled={disabled} label={label} aria-invalid={message !== undefined ? true : undefined} aria-describedby={errorId} onChange={next => set(next)} />
          </div>
        );
        break;
      default:
        return null;
    }
    return (
      <>
        {control}
        {inheritedFrom && <p className="text-[11px] text-subtle" data-testid={`style-${key}-note`}>{text('inheritedFrom', 'Inherited from {device}', { device: deviceName(inheritedFrom) })}</p>}
        {message !== undefined && <p id={errorId} role="alert" className="text-xs text-error">{message}</p>}
      </>
    );
  };

  const renderSingle = (key: string) => {
    const def = known[key];
    const eff = effective(block, layer, key);
    const label = text(`key.${key}`, key, { device: deviceName(layer) });
    const id = `${ids}-${key}`;
    const labelId = `${id}-label`;
    const muted = !eff.own && eff.value !== undefined;
    const control = renderControl(key, id, label, {});
    if (control === null) return null;
    const attrs = { 'data-testid': `style-${key}`, 'data-own': eff.own || undefined, 'data-inherited': muted || undefined };
    if (def.kind === 'boolean') {
      return (
        <div key={key} className="flex items-start justify-between gap-2" {...attrs}>
          <span id={labelId} className="sr-only">{label}</span>
          <div className="min-w-0 flex-1 space-y-1">{control}</div>
          {eff.own && resetButton(key, label, 'text')}
        </div>
      );
    }
    return (
      <div key={key} className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-x-2" {...attrs}>
        <div className="min-w-0 pt-1">
          <label id={labelId} htmlFor={def.kind === 'enum' || def.kind === 'media' ? id : undefined} title={label} className={`block text-xs leading-tight ${muted ? 'text-muted' : 'text-heading'}`}>{label}</label>
          {eff.own && resetButton(key, label, 'text')}
        </div>
        <div className="min-w-0 space-y-1">{control}</div>
      </div>
    );
  };

  const renderPair = (prefix: string, [top, bottom]: [string, string]) => {
    const title = text(`pair.${prefix}`, `${prefix.charAt(0).toUpperCase()}${prefix.slice(1)} Y`);
    const half = (key: string, side: 'top' | 'bottom') => {
      const eff = effective(block, layer, key);
      const label = text(`key.${key}`, key, { device: deviceName(layer) });
      const id = `${ids}-${key}`;
      const muted = !eff.own && eff.value !== undefined;
      return (
        <div key={key} className="min-w-0 space-y-1" data-testid={`style-${key}`} data-own={eff.own || undefined} data-inherited={muted || undefined}>
          <div className="flex items-center justify-between gap-1">
            <span id={`${id}-label`} className="sr-only">{label}</span>
            <span aria-hidden className="text-[11px] text-subtle">{text(`pair.${side}`, side === 'top' ? 'Top' : 'Bottom')}</span>
            {eff.own && resetButton(key, label, 'icon')}
          </div>
          {renderControl(key, id, label, { pair: true })}
        </div>
      );
    };
    return (
      <div key={`pair-${prefix}`} className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-x-2" data-testid={`style-pair-${prefix}`}>
        <span className="truncate pt-1 text-xs text-heading" title={title}>{title}</span>
        <div className="grid min-w-0 grid-cols-2 gap-2">{half(top, 'top')}{half(bottom, 'bottom')}</div>
      </div>
    );
  };

  const sections = groups.map(({ group, keys }) => {
    const visible = keys.filter(key => !hiddenHere(key));
    const rows = pairRows(visible, known).map(row => (row.kind === 'pair' ? renderPair(row.prefix, row.keys) : renderSingle(row.key)));
    if (visible.length === 0 || rows.every(row => row === null)) return null;
    const count = overriddenKeys(block, layer, visible).length;
    const failing = visible.some(key => errors?.has(errorKeyOf(key)));
    const open = failing || (stored[group] ?? (OPEN_BY_DEFAULT.has(group) || count > 0));
    const toggle = () => {
      const next = { ...stored, [group]: !open };
      setStored(next);
      writeSession(SECTIONS_KEY, JSON.stringify(next));
    };
    const heading = groupLabel(group, text);
    return (
      <section key={group} className="border-t border-border pt-1" data-testid={`style-group-${group}`} data-open={open || undefined}>
        <h3 className="text-xs">
          <button
            type="button"
            id={`${ids}-g-${group}`}
            aria-expanded={open}
            aria-controls={`${ids}-p-${group}`}
            onClick={toggle}
            className="flex w-full items-center gap-2 rounded py-1.5 text-left font-medium text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <svg aria-hidden width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-muted transition-transform ${open ? 'rotate-90' : ''}`}><path d="m9 6 6 6-6 6" /></svg>
            <span className="flex-1">{heading}</span>
            {count > 0 && (
              <span data-testid={`style-count-${group}`} title={text('overridden', '{count} changed', { count })} className="min-w-[1.25rem] rounded-full bg-primary px-1.5 text-center text-[10px] font-medium leading-4 text-on-primary">
                <span aria-hidden>{count}</span>
                <span className="sr-only">{text('overridden', '{count} changed', { count })}</span>
              </span>
            )}
          </button>
        </h3>
        <div id={`${ids}-p-${group}`} role="group" aria-labelledby={`${ids}-g-${group}`} hidden={!open} className="space-y-3 pb-3 pt-1">{rows}</div>
      </section>
    );
  });
  const matched = new Set(shownKeys.map(errorKeyOf));
  const rest = [...(errors ?? [])].filter(([path]) => !matched.has(path));
  const base = layer === 'base';
  const context = base
    ? text('context.base', 'Editing: {device} (applies to every screen)', { device: t(`site.form.device.${device}`) })
    : text('context.override', 'Editing: {device} (overrides the Desktop styles)', { device: t(`site.form.device.${device}`) });

  return (
    <div className="space-y-3" data-testid="style-tab">
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted" data-testid="style-layer">
          <svg aria-hidden data-device={device} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">{DEVICE_GLYPH[device]}</svg>
          <span className="min-w-0">{context}</span>
        </p>
        {overridden.length > 0 && (
          <button
            type="button"
            disabled={disabled}
            data-testid="style-reset-all"
            title={text('resetAllTitle', 'Reset every style of this block on {device}', { device: t(`site.form.device.${device}`) })}
            onClick={() => resetKeys(overridden)}
            className="shrink-0 rounded px-1.5 py-0.5 text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
          >
            {text('resetAll', 'Reset all')}
          </button>
        )}
      </div>
      {rest.length > 0 && (
        <ul role="alert" className="space-y-1 text-xs text-error" data-testid="style-errors">
          {rest.map(([path, message]) => <li key={path}>{message}</li>)}
        </ul>
      )}
      <div>{sections}</div>
      {baseOnlyElsewhere && <p role="note" className="text-xs text-subtle" data-testid="style-base-only">{text('baseOnly', 'Some options can only be set for Desktop.')}</p>}
    </div>
  );
}

const GROUP_FALLBACK: Record<Group, string> = { spacing: 'Spacing', size: 'Size', layout: 'Layout', look: 'Look', visibility: 'Visibility', more: 'More' };
const groupLabel = (group: Group, text: (key: string, fallback: string) => string) => text(`group.${group}`, GROUP_FALLBACK[group]);
