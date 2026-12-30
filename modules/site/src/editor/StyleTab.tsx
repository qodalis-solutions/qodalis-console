import { useId, type ReactNode } from 'react';
import { Select, Switch } from '@qodalis/console-kit';
import type { BlockDefinition, Catalog, ThemeTokens } from '@qodalis/site-engine';
import type { BlockNode } from '../api';
import { useI18n } from '../i18n';
import { ChoiceGroup, type Choice } from './StyleControls';
import StyleMedia from './styleMedia';
import { deviceOf, effective, groupKeys, layerOf, ownValue, type Group, type Layer } from './styleModel';
import type { Device } from './model';

/** More than this many values: a select, not a row of buttons. */
const SEGMENT_MAX = 7;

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

/** The Style tab of the right panel, built from the engine's catalogue (`catalog.styles` and the block's `definition.styles`). */
export default function StyleTab({ siteId, block, definition, device, styles, theme, errors, onChange, disabled }: StyleTabProps) {
  const { t, blockTitle } = useI18n();
  const ids = useId();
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
  const matched = new Set<string>();

  const title = (
    <header>
      <h2 className="text-sm font-medium text-heading">{blockTitle(definition.type, definition.title)}</h2>
      <p className="text-xs text-subtle">{t('site.canvas.right.style')}</p>
    </header>
  );
  if (groups.length === 0) {
    return (
      <div className="space-y-4" data-testid="style-tab">
        {title}
        <p role="note" className="rounded-lg border border-dashed border-border bg-control px-3 py-4 text-center text-sm text-muted" data-testid="style-none">{text('none', 'This block has no style options.')}</p>
      </div>
    );
  }

  const renderRow = (key: string) => {
    const def = known[key];
    const eff = effective(block, layer, key);
    const label = text(`key.${key}`, key, { device: deviceName(layer) });
    const id = `${ids}-${key}`;
    const labelId = `${id}-label`;
    const errorKey = `${layer === 'base' ? 'base' : layer}.${key}`;
    const message = errors?.get(errorKey);
    if (message !== undefined) matched.add(errorKey);
    const errorId = message !== undefined ? `${id}-error` : undefined;
    const inheritedFrom = !eff.own && eff.from ? eff.from : null;
    const muted = !eff.own && eff.value !== undefined;
    const valueLabel = (value: string) => text(`value.${key}.${value}`, value);

    const set = (value: string | boolean | undefined) => onChange(layer, key, value);
    let control: ReactNode;
    switch (def.kind) {
      case 'enum': {
        const values = def.values ?? [];
        const own = ownValue(block, layer, key);
        const inherited = typeof eff.value === 'string' && !eff.own ? eff.value : undefined;
        if (values.length > SEGMENT_MAX) {
          control = (
            <div className={muted ? 'opacity-70' : undefined}>
              <Select
                id={id}
                size="md"
                width="full"
                label={label}
                options={values.map(v => ({ value: v, label: valueLabel(v) }))}
                value={typeof own === 'string' ? own : null}
                disabled={disabled}
                invalid={message !== undefined}
                aria-describedby={errorId}
                placeholder={inherited ? valueLabel(inherited) : text('notSet', 'Not set')}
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
        control = (
          <div className="space-y-1">
            <ChoiceGroup
              labelledBy={labelId}
              describedBy={errorId}
              variant="swatch"
              choices={choices}
              value={typeof own === 'string' ? own : undefined}
              inherited={!eff.own ? shown : undefined}
              disabled={disabled}
              onChange={v => set(v === '' ? undefined : v)}
            />
            {shown !== undefined && <p className={`text-xs ${muted ? 'text-subtle italic' : 'text-muted'}`}>{choices.find(c => c.value === shown)?.label ?? shown}</p>}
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
      <div key={key} className="space-y-1" data-testid={`style-${key}`} data-own={eff.own || undefined} data-inherited={muted || undefined}>
        <div className="flex items-center justify-between gap-2">
          {def.kind === 'boolean' ? <span id={labelId} className="sr-only">{label}</span> : <label id={labelId} htmlFor={def.kind === 'enum' || def.kind === 'media' ? id : undefined} className={`text-xs ${muted ? 'text-muted' : 'text-heading'}`}>{label}</label>}
          <span className="flex items-center gap-2">
            {inheritedFrom && <span className="text-[11px] text-subtle">{text('inheritedFrom', 'Inherited from {device}', { device: deviceName(inheritedFrom) })}</span>}
            {eff.own && (
              <button
                type="button"
                disabled={disabled}
                aria-label={text('reset', 'Reset {name}', { name: label })}
                title={text('reset', 'Reset {name}', { name: label })}
                onClick={() => set(undefined)}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-muted enabled:hover:bg-control-hover enabled:hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
              >
                {RESET_ICON}
              </button>
            )}
          </span>
        </div>
        {control}
        {message !== undefined && <p id={errorId} role="alert" className="text-xs text-error">{message}</p>}
      </div>
    );
  };

  const sections = groups.map(({ group, keys }) => {
    const rows = keys.filter(key => !hiddenHere(key)).map(renderRow);
    if (rows.every(row => row === null) || rows.length === 0) return null;
    return (
      <section key={group} aria-labelledby={`${ids}-g-${group}`} className="space-y-3" data-testid={`style-group-${group}`}>
        <h3 id={`${ids}-g-${group}`} className="border-b border-border pb-1 text-xs font-medium uppercase tracking-wide text-subtle">{groupLabel(group, text)}</h3>
        {rows}
      </section>
    );
  });
  const rest = [...(errors ?? [])].filter(([path]) => !matched.has(path));

  return (
    <div className="space-y-4" data-testid="style-tab">
      {title}
      <p className="text-xs text-muted" data-testid="style-layer">{text('editing', 'Editing the look for {device}', { device: t(`site.form.device.${device}`) })}</p>
      {rest.length > 0 && (
        <ul role="alert" className="space-y-1 text-xs text-error" data-testid="style-errors">
          {rest.map(([path, message]) => <li key={path}>{message}</li>)}
        </ul>
      )}
      {sections}
      {baseOnlyElsewhere && <p role="note" className="text-xs text-subtle" data-testid="style-base-only">{text('baseOnly', 'Some options can only be set for Desktop.')}</p>}
    </div>
  );
}

const GROUP_FALLBACK: Record<Group, string> = { spacing: 'Spacing', size: 'Size', layout: 'Layout', look: 'Look', visibility: 'Visibility', more: 'More' };
const groupLabel = (group: Group, text: (key: string, fallback: string) => string) => text(`group.${group}`, GROUP_FALLBACK[group]);
