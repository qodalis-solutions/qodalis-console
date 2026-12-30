// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { fakeConsole, mountExtension } from '@qodalis/console-kit/testing';
import { defineExtension, type ConsoleExtension } from '@qodalis/console-kit';
import { catalog, defaultTheme, type BlockDefinition, type Catalog } from '@qodalis/site-engine';
import type { BlockNode } from './api';
import AdvancedTab from './editor/AdvancedTab';
import StyleTab, { type StyleTabProps } from './editor/StyleTab';
import { setStyleValue, type Layer } from './editor/styleModel';
import type { Device } from './editor/model';

vi.mock('./pickers/MediaPicker', () => ({
  default: (p: { id?: string; label: string; value: string | null; onChange: (v: string | null) => void; disabled?: boolean }) => (
    <input id={p.id} aria-label={`picker ${p.label}`} value={p.value ?? ''} disabled={p.disabled} onChange={e => p.onChange(e.target.value || null)} />
  ),
}));

const SECTIONS = 'site.editor.style.sections';
const ALL_OPEN = JSON.stringify({ spacing: true, size: true, layout: true, look: true, visibility: true, more: true });

let unmount: (() => void) | undefined;
beforeEach(() => {
  window.sessionStorage.setItem(SECTIONS, ALL_OPEN);
});
afterEach(() => {
  window.sessionStorage.removeItem(SECTIONS);
  unmount?.();
  unmount = undefined;
  cleanup();
});

interface Harness {
  calls: Array<[Layer, string, unknown]>;
  block: () => BlockNode;
  setDevice: (d: Device) => void;
}

const hero = catalog.blocks.find(b => b.type === 'hero')!;
const THEME = { colors: defaultTheme.colors, palette: [{ id: 'brand', name: 'Brand', light: '#ff0000', dark: '#aa0000' }] };

async function mount(props: Partial<StyleTabProps> = {}, initial: BlockNode = { id: 'b1', type: 'hero', settings: {} }, definition: BlockDefinition = hero, device: Device = 'desktop'): Promise<Harness> {
  const h: Harness = { calls: [], block: () => initial, setDevice: () => {} };
  function Host() {
    const [block, setBlock] = useState<BlockNode>(initial);
    const [dev, setDev] = useState<Device>(device);
    h.block = () => block;
    h.setDevice = setDev;
    return (
      <StyleTab
        siteId="s1"
        block={block}
        definition={definition}
        device={dev}
        styles={catalog.styles}
        theme={THEME}
        onChange={(layer, key, value) => {
          h.calls.push([layer, key, value]);
          setBlock(b => setStyleValue(b, layer, key, value));
        }}
        {...props}
      />
    );
  }
  const fake = fakeConsole('site', { server: () => new Response('{}'), permissions: ['*'] });
  unmount = await mountExtension(defineExtension(Host) as ConsoleExtension, fake.context);
  return h;
}

const group = (name: string) => screen.getByRole('radiogroup', { name });
const choose = (g: string, option: string) => fireEvent.click(within(group(g)).getByRole('radio', { name: option }));

describe('built from the catalogue', () => {
  it('shows a control for every style key of the block, in the catalogue\'s order, grouped by name', async () => {
    await mount();
    const keys = [...document.querySelectorAll('[data-testid^="style-"][data-testid]')].map(el => el.getAttribute('data-testid')!).filter(id => id !== 'style-tab' && !/^style-(group|pair|count|errors|reset-all)|^style-layer$|-note$/.test(id));
    expect([...keys].sort()).toEqual(hero.styles!.map(k => `style-${k}`).sort());
    // inside a group the catalogue's order is kept
    const spacing = hero.styles!.filter(k => /^(padding|margin)|^gap$/.test(k));
    expect(keys.filter(k => spacing.includes(k.slice(6)))).toEqual(spacing.map(k => `style-${k}`));
    expect(screen.getByTestId('style-group-spacing')).toBeTruthy();
    expect(screen.getByTestId('style-group-look')).toBeTruthy();
    expect(screen.getByTestId('style-group-visibility')).toBeTruthy();
    expect(screen.getByText('Padding top')).toBeTruthy();
  });

  it('is not hard-coded: an extra key and an unknown group come from the catalogue, with the key name as label', async () => {
    const custom: Catalog = {
      ...catalog,
      styles: {
        breakpoints: ['base', 'tablet', 'mobile'],
        keys: { sparkle: { abbr: 'sp', kind: 'enum', values: ['off', 'low', 'high'] }, tint: { abbr: 'ti', kind: 'color', values: ['red', 'blue'] }, ...catalog.styles!.keys },
      },
    };
    const def: BlockDefinition = { ...hero, styles: ['sparkle', 'tint', 'gap'] };
    const h = await mount({ styles: custom.styles }, { id: 'b1', type: 'hero', settings: {} }, def);
    expect(screen.getByTestId('style-group-more')).toBeTruthy();
    expect(screen.getByTestId('style-group-spacing')).toBeTruthy();
    expect(screen.queryByTestId('style-paddingTop')).toBeNull();
    choose('sparkle', 'high');
    expect(h.calls.at(-1)).toEqual(['base', 'sparkle', 'high']);
    // an unknown colour value has no swatch colour and still works
    fireEvent.click(within(group('tint')).getByRole('radio', { name: 'blue' }));
    expect(h.calls.at(-1)).toEqual(['base', 'tint', 'blue']);
  });

  it('says so when the block takes no style', async () => {
    await mount({}, { id: 'b1', type: 'hero', settings: {} }, { ...hero, styles: [] });
    expect(screen.getByTestId('style-none').textContent).toBe('This block has no style options.');
    unmount?.();
    await mount({ styles: undefined });
    expect(screen.getByTestId('style-none')).toBeTruthy();
  });

  it('skips a key of the block that the catalogue does not describe', async () => {
    await mount({}, { id: 'b1', type: 'hero', settings: {} }, { ...hero, styles: ['ghost', 'gap'] });
    expect(screen.queryByTestId('style-ghost')).toBeNull();
    expect(screen.getByTestId('style-gap')).toBeTruthy();
  });
});

describe('writes by kind and layer', () => {
  it('an enum writes the layer of the device: desktop base, tablet, mobile', async () => {
    const h = await mount();
    choose('Width', 'Wide');
    expect(h.calls.at(-1)).toEqual(['base', 'width', 'wide']);
    expect(h.block().style).toEqual({ base: { width: 'wide' } });
    act(() => h.setDevice('tablet'));
    choose('Width', 'Normal');
    expect(h.calls.at(-1)).toEqual(['tablet', 'width', 'normal']);
    act(() => h.setDevice('mobile'));
    choose('Width', 'Full');
    expect(h.block().style).toEqual({ base: { width: 'wide' }, tablet: { width: 'normal' }, mobile: { width: 'full' } });
  });

  it('a long list of values is a select', async () => {
    const many = { ...catalog.styles!, keys: { ...catalog.styles!.keys, gap: { abbr: 'gp', kind: 'enum' as const, values: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] } } };
    const h = await mount({ styles: many }, { id: 'b1', type: 'hero', settings: {} }, { ...hero, styles: ['gap'] });
    expect(screen.queryByRole('radiogroup', { name: 'Gap' })).toBeNull();
    fireEvent.click(screen.getByRole('combobox', { name: 'Gap' }));
    fireEvent.click(await screen.findByRole('option', { name: 'c' }));
    expect(h.calls.at(-1)).toEqual(['base', 'gap', 'c']);
  });

  it('a colour is a swatch of the catalogue, of the theme palette, or none', async () => {
    const h = await mount();
    const bg = within(group('Background'));
    fireEvent.click(bg.getByRole('radio', { name: 'Primary' }));
    expect(h.calls.at(-1)).toEqual(['base', 'background', 'primary']);
    fireEvent.click(bg.getByRole('radio', { name: 'Brand' }));
    expect(h.calls.at(-1)).toEqual(['base', 'background', 'palette:brand']);
    expect(bg.getByRole('radio', { name: 'Brand' }).getAttribute('aria-checked')).toBe('true');
    // text colour has no "none" value: its None swatch clears
    const text = within(group('Text colour'));
    fireEvent.click(text.getByRole('radio', { name: 'Light' }));
    fireEvent.click(text.getByRole('radio', { name: 'None' }));
    expect(h.calls.at(-1)).toEqual(['base', 'textColor', undefined]);
    // the swatch shows the colour
    expect((bg.getByRole('radio', { name: 'Brand' }).firstElementChild as HTMLElement).style.background).toBe('rgb(255, 0, 0)');
  });

  it('a palette colour the theme no longer has shows as missing, and can be replaced or reset', async () => {
    const h = await mount({}, { id: 'b1', type: 'hero', settings: {}, style: { base: { background: 'palette:gone' } } });
    const missing = within(group('Background')).getByRole('radio', { name: 'Missing colour: gone' });
    expect(missing.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(group('Background')).getByRole('radio', { name: 'Surface' }));
    expect(h.calls.at(-1)).toEqual(['base', 'background', 'surface']);
  });

  it('the background image uses the media picker, on desktop only', async () => {
    const h = await mount();
    fireEvent.change(screen.getByLabelText('picker Background image'), { target: { value: 'm1' } });
    expect(h.calls.at(-1)).toEqual(['base', 'backgroundImage', 'm1']);
    fireEvent.change(screen.getByLabelText('picker Background image'), { target: { value: '' } });
    expect(h.calls.at(-1)).toEqual(['base', 'backgroundImage', undefined]);
    fireEvent.change(screen.getByLabelText('picker Background image'), { target: { value: 'x'.repeat(65) } });
    expect(h.calls.at(-1)).toEqual(['base', 'backgroundImage', undefined]);
    expect(h.calls).toHaveLength(2);
    act(() => h.setDevice('tablet'));
    expect(screen.queryByTestId('style-backgroundImage')).toBeNull();
    expect(screen.getByTestId('style-base-only').textContent).toBe('Some options can only be set for Desktop.');
    act(() => h.setDevice('desktop'));
    expect(screen.queryByTestId('style-base-only')).toBeNull();
  });

  it('hidden is a switch named after the device', async () => {
    const h = await mount();
    const toggle = screen.getByRole('switch', { name: 'Hidden on Desktop' });
    fireEvent.click(toggle);
    expect(h.calls.at(-1)).toEqual(['base', 'hidden', true]);
    act(() => h.setDevice('mobile'));
    // mobile inherits "hidden" from desktop: shown on, greyed, with no reset
    expect(screen.getByRole('switch', { name: 'Hidden on Mobile' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('switch', { name: 'Hidden on Mobile' }));
    expect(h.calls.at(-1)).toEqual(['mobile', 'hidden', false]);
    expect(h.block().style).toEqual({ base: { hidden: true }, mobile: { hidden: false } });
  });
});

describe('inheritance and reset', () => {
  const styled: BlockNode = { id: 'b1', type: 'hero', settings: {}, style: { base: { width: 'wide', align: 'center' }, tablet: { width: 'normal' } } };

  it('shows the inherited value outlined with where it comes from, and no reset', async () => {
    const h = await mount({}, styled, hero, 'mobile');
    const row = screen.getByTestId('style-width');
    expect(row.getAttribute('data-inherited')).toBe('true');
    expect(within(row).getByText('Inherited from Tablet')).toBeTruthy();
    expect(within(row).queryByRole('button', { name: /^Reset/ })).toBeNull();
    const chip = within(row).getByRole('radio', { name: 'Normal' });
    expect(chip.getAttribute('data-inherited')).toBe('true');
    expect(chip.getAttribute('aria-checked')).toBe('false');
    expect(chip.className).toContain('border-dashed');
    expect(chip.className).toContain('text-primary');
    expect(chip.className).not.toContain('bg-primary');
    expect(within(screen.getByTestId('style-align')).getByText('Inherited from Desktop')).toBeTruthy();
    expect(h.calls).toHaveLength(0);
  });

  it('fills the chip of an own value and shows no note', async () => {
    await mount({}, styled, hero, 'tablet');
    const row = screen.getByTestId('style-width');
    const chip = within(row).getByRole('radio', { name: 'Normal' });
    expect(chip.getAttribute('aria-checked')).toBe('true');
    expect(chip.className).toContain('bg-primary');
    expect(chip.className).toContain('text-on-primary');
    expect(within(row).queryByText(/Inherited/)).toBeNull();
  });

  it('shows the default dimmed when nothing is set or inherited, and the hint "Default" when the key has none', async () => {
    await mount({}, { id: 'b1', type: 'hero', settings: {} }, hero, 'desktop');
    // shadow has a "none" value: the default
    const none = within(screen.getByTestId('style-shadow')).getByRole('radio', { name: 'none' });
    expect(none.getAttribute('data-default')).toBe('true');
    expect(none.getAttribute('aria-checked')).toBe('false');
    expect(none.className).toContain('opacity-70');
    // width has no default value: no chip is selected
    expect(within(screen.getByTestId('style-width')).getAllByRole('radio').some(r => r.hasAttribute('data-default') || r.getAttribute('aria-checked') === 'true')).toBe(false);
    // a colour without a default value says "Default"
    unmount?.();
    const custom: Catalog['styles'] = { breakpoints: ['base'], keys: { tint: { abbr: 'ti', kind: 'color', values: ['red', 'blue'] }, level: { abbr: 'lv', kind: 'enum', values: ['a', 'b'], default: 'b' } as never } };
    await mount({ styles: custom }, { id: 'b1', type: 'hero', settings: {} }, { ...hero, styles: ['tint', 'level'] });
    expect(within(screen.getByTestId('style-tint')).getByText('Default')).toBeTruthy();
    // the catalogue's own `default` wins
    expect(within(screen.getByTestId('style-level')).getByRole('radio', { name: 'b' }).getAttribute('data-default')).toBe('true');
  });

  it('a colour with a default swatch shows it dimmed and no text line; a label wraps instead of truncating', async () => {
    unmount?.();
    const styles: Catalog['styles'] = { breakpoints: ['base'], keys: { tone: { abbr: 'to', kind: 'color', values: ['red', 'blue'], default: 'red' } as never } };
    await mount({ styles }, { id: 'b1', type: 'hero', settings: {} }, { ...hero, styles: ['tone'] });
    const row = screen.getByTestId('style-tone');
    const red = within(row).getByRole('radio', { name: 'red' });
    expect(red.getAttribute('data-default')).toBe('true');
    expect(red.className).toContain('ring-primary/60');
    expect(red.className).toContain('opacity-70');
    expect(within(row).queryByText('Default')).toBeNull();
    expect(within(row).queryByText(/^Default:/)).toBeNull();
    const label = within(row).getByText('tone');
    expect(label.className).not.toContain('truncate');
    expect(label.className).toContain('leading-tight');
    expect(label.getAttribute('title')).toBe('tone');
  });

  it('colour swatches: own = ring and check mark, inherited = dashed', async () => {
    await mount({}, { id: 'b1', type: 'hero', settings: {}, style: { base: { background: 'primary', textColor: 'muted' }, tablet: { textColor: 'light' } } }, hero, 'tablet');
    const own = within(group('Text colour')).getByRole('radio', { name: 'Light' });
    expect(own.className).toContain('ring-2');
    expect(own.querySelector('[data-check]')).toBeTruthy();
    const inherited = within(group('Background')).getByRole('radio', { name: 'Primary' });
    expect(inherited.className).toContain('border-dashed');
    expect(inherited.querySelector('[data-check]')).toBeNull();
    expect(own.className).toContain('h-6');
  });

  it('shows an own value normally with a Reset that removes it and cleans up empty objects', async () => {
    const h = await mount({}, styled, hero, 'tablet');
    const row = screen.getByTestId('style-width');
    expect(row.getAttribute('data-inherited')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reset Width' }));
    expect(h.calls.at(-1)).toEqual(['tablet', 'width', undefined]);
    expect(h.block().style).toEqual({ base: { width: 'wide', align: 'center' } });
    expect(within(screen.getByTestId('style-width')).getByText('Inherited from Desktop')).toBeTruthy();
    act(() => h.setDevice('desktop'));
    fireEvent.click(screen.getByRole('button', { name: 'Reset Width' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset Text alignment' }));
    expect('style' in h.block()).toBe(false);
  });

  it('Reset all clears every own key of the layer at once, only that layer, and is absent without overrides', async () => {
    const calls: Array<[Layer, string[]]> = [];
    const block: BlockNode = { id: 'b1', type: 'hero', settings: {}, style: { base: { width: 'wide', paddingTop: 'lg' }, tablet: { align: 'left' } } };
    const h = await mount({ onResetKeys: (layer, keys) => calls.push([layer, keys]) }, block, hero, 'desktop');
    fireEvent.click(screen.getByTestId('style-reset-all'));
    expect(calls).toEqual([['base', ['paddingTop', 'width']]]);
    act(() => h.setDevice('mobile'));
    expect(screen.queryByTestId('style-reset-all')).toBeNull();
  });

  it('Reset all falls back to one change per key', async () => {
    const h = await mount({}, { id: 'b1', type: 'hero', settings: {}, style: { base: { width: 'wide', align: 'center' } } });
    fireEvent.click(screen.getByTestId('style-reset-all'));
    expect('style' in h.block()).toBe(false);
    expect(h.calls.map(c => c[1]).sort()).toEqual(['align', 'width']);
    expect(screen.queryByTestId('style-reset-all')).toBeNull();
  });
});

describe('the device context', () => {
  it('says which screen is edited, with its icon, and that tablet and mobile override desktop', async () => {
    const h = await mount();
    const line = screen.getByTestId('style-layer');
    expect(line.textContent).toBe('Editing: Desktop (applies to every screen)');
    expect(line.querySelector('svg')?.getAttribute('data-device')).toBe('desktop');
    act(() => h.setDevice('tablet'));
    expect(screen.getByTestId('style-layer').textContent).toBe('Editing: Tablet (overrides the Desktop styles)');
    expect(screen.getByTestId('style-layer').querySelector('svg')?.getAttribute('data-device')).toBe('tablet');
    act(() => h.setDevice('mobile'));
    expect(screen.getByTestId('style-layer').textContent).toBe('Editing: Mobile (overrides the Desktop styles)');
  });
});

describe('sections', () => {
  const closed = () => window.sessionStorage.removeItem(SECTIONS);
  const toggle = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });

  it('opens Spacing and Look and closes the others by default', async () => {
    closed();
    await mount();
    expect(toggle('Spacing').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('Look').getAttribute('aria-expanded')).toBe('true');
    for (const name of ['Size', 'Layout', 'Visibility']) expect(toggle(name).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByTestId('style-group-size').querySelector('[role="group"]')?.hasAttribute('hidden')).toBe(true);
    expect(screen.queryByRole('radiogroup', { name: 'Width' })).toBeNull();
    fireEvent.click(toggle('Size'));
    expect(screen.getByRole('radiogroup', { name: 'Width' })).toBeTruthy();
  });

  it('opens a closed section that holds an override, and shows how many keys the layer changed', async () => {
    closed();
    await mount({}, { id: 'b1', type: 'hero', settings: {}, style: { base: { width: 'wide', paddingTop: 'lg', paddingX: 'sm' }, tablet: { align: 'left' } } });
    expect(toggle('Size').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('Layout').getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByTestId('style-count-size').textContent).toContain('1');
    expect(screen.getByTestId('style-count-spacing').textContent).toContain('2');
    expect(screen.queryByTestId('style-count-look')).toBeNull();
  });

  it('remembers what the person opened and closed for the session', async () => {
    closed();
    await mount();
    fireEvent.click(toggle('Layout'));
    fireEvent.click(toggle('Spacing'));
    expect(JSON.parse(window.sessionStorage.getItem(SECTIONS)!)).toEqual({ layout: true, spacing: false });
    unmount?.();
    await mount();
    expect(toggle('Layout').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('Spacing').getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps a section with an error open', async () => {
    closed();
    await mount({ errors: new Map([['base.align', 'Bad.']]) });
    expect(toggle('Layout').getAttribute('aria-expanded')).toBe('true');
  });
});

describe('pairs', () => {
  it('shows paddingTop and paddingBottom side by side as "Padding Y", each its own key', async () => {
    const h = await mount();
    const pair = screen.getByTestId('style-pair-padding');
    expect(within(pair).getByText('Padding Y')).toBeTruthy();
    expect(within(pair).getByTestId('style-paddingTop')).toBeTruthy();
    expect(within(pair).getByTestId('style-paddingBottom')).toBeTruthy();
    expect(within(screen.getByTestId('style-pair-margin')).getByText('Margin Y')).toBeTruthy();
    // paddingX stays a normal row
    expect(screen.getByTestId('style-paddingX').closest('[data-testid^="style-pair"]')).toBeNull();
    fireEvent.click(screen.getByRole('combobox', { name: 'Padding top' }));
    fireEvent.click(await screen.findByRole('option', { name: 'lg' }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Padding bottom' }));
    fireEvent.click(await screen.findByRole('option', { name: 'sm' }));
    expect(h.calls).toEqual([['base', 'paddingTop', 'lg'], ['base', 'paddingBottom', 'sm']]);
    expect(h.block().style).toEqual({ base: { paddingTop: 'lg', paddingBottom: 'sm' } });
    // each half resets alone
    fireEvent.click(screen.getByRole('button', { name: 'Reset Padding top' }));
    expect(h.block().style).toEqual({ base: { paddingBottom: 'sm' } });
  });

  it('pairs any Top/Bottom couple of the catalogue, and leaves an unpaired Top alone', async () => {
    const styles: Catalog['styles'] = {
      breakpoints: ['base'],
      keys: {
        insetTop: { abbr: 'it', kind: 'enum', values: ['a', 'b'] },
        insetBottom: { abbr: 'ib', kind: 'enum', values: ['a', 'b'] },
        edgeTop: { abbr: 'et', kind: 'enum', values: ['a', 'b'] },
      },
    };
    await mount({ styles }, { id: 'b1', type: 'hero', settings: {} }, { ...hero, styles: ['insetTop', 'edgeTop', 'insetBottom'] });
    const pair = screen.getByTestId('style-pair-inset');
    expect(within(pair).getByTestId('style-insetTop')).toBeTruthy();
    expect(within(pair).getByTestId('style-insetBottom')).toBeTruthy();
    expect(within(pair).getByText('Inset Y')).toBeTruthy();
    expect(screen.queryByTestId('style-pair-edge')).toBeNull();
    expect(screen.getByTestId('style-edgeTop').closest('[data-testid^="style-pair"]')).toBeNull();
    expect(within(screen.getByTestId('style-edgeTop')).getByRole('radiogroup', { name: 'edgeTop' })).toBeTruthy();
  });

  it('shows the inherited or default value of a half as its placeholder, dimmed', async () => {
    await mount({}, { id: 'b1', type: 'hero', settings: {}, style: { base: { paddingTop: 'lg' } } }, hero, 'tablet');
    const top = screen.getByTestId('style-paddingTop');
    expect(within(top).getByText('Inherited from Desktop')).toBeTruthy();
    expect(top.querySelector('[data-select-state="inherited"]')).toBeTruthy();
    expect(screen.getByTestId('style-paddingBottom').querySelector('[data-select-state="default"]')).toBeTruthy();
  });
});

describe('validation', () => {
  it('shows the message under the control of its path and lists the others on top', async () => {
    await mount({ errors: new Map([['base.width', 'Not a width.'], ['tablet.backgroundImage', 'Desktop only.'], ['tablet', 'Not an object.']]) });
    const alert = within(screen.getByTestId('style-width')).getByRole('alert');
    expect(alert.textContent).toBe('Not a width.');
    expect(group('Width').getAttribute('aria-describedby')).toBe(alert.id);
    expect(within(screen.getByTestId('style-errors')).getAllByRole('listitem').map(li => li.textContent)).toEqual(['Desktop only.', 'Not an object.']);
  });
});

describe('read only and keyboard', () => {
  it('disables every control for a viewer', async () => {
    const h = await mount({ disabled: true }, { id: 'b1', type: 'hero', settings: {}, style: { base: { width: 'wide', paddingTop: 'lg', background: 'primary' } } });
    for (const el of document.querySelectorAll('[data-testid^="style-"] button:not([aria-expanded]), [data-testid^="style-"] input')) expect((el as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(group('Width')).getByRole('radio', { name: 'Narrow' }));
    expect(h.calls).toHaveLength(0);
  });

  it('moves and chooses with the arrow keys in a segmented control, one tab stop, every control labelled', async () => {
    const h = await mount({}, { id: 'b1', type: 'hero', settings: {}, style: { base: { width: 'normal' } } });
    const g = within(group('Width'));
    const radios = g.getAllByRole('radio');
    expect(radios.filter(r => r.tabIndex === 0)).toHaveLength(1);
    expect(g.getByRole('radio', { name: 'Normal' }).tabIndex).toBe(0);
    fireEvent.keyDown(g.getByRole('radio', { name: 'Normal' }), { key: 'ArrowRight' });
    expect(h.calls.at(-1)).toEqual(['base', 'width', 'wide']);
    fireEvent.keyDown(g.getByRole('radio', { name: 'Wide' }), { key: 'End' });
    expect(h.calls.at(-1)).toEqual(['base', 'width', 'full']);
    fireEvent.keyDown(g.getByRole('radio', { name: 'Full' }), { key: 'Home' });
    expect(h.calls.at(-1)).toEqual(['base', 'width', 'narrow']);
    // every control has a name
    for (const el of screen.getAllByRole('radiogroup')) expect(el.getAttribute('aria-labelledby')).toBeTruthy();
    for (const el of screen.getAllByRole('switch')) expect(el.getAttribute('aria-labelledby') || el.getAttribute('aria-label')).toBeTruthy();
    for (const el of screen.getAllByRole('radio')) expect(el.getAttribute('title')).toBeTruthy();
  });
});

describe('visibility agrees with style.<layer>.hidden', () => {
  it('the Advanced tab shows the screens hidden by style, also from the legacy hideOn', async () => {
    const def: BlockDefinition = { ...hero };
    const fake = fakeConsole('site', { server: () => new Response('{}'), permissions: ['*'] });
    function Host() {
      return (
        <>
          <AdvancedTab siteId="s1" block={{ id: 'a', type: 'hero', settings: {}, style: { base: { hidden: true }, tablet: { hidden: false } } }} definition={def} onChange={() => {}} onHideOnChange={() => {}} />
        </>
      );
    }
    unmount = await mountExtension(defineExtension(Host) as ConsoleExtension, fake.context);
    expect((screen.getByRole('checkbox', { name: 'Desktop' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'Tablet' }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole('checkbox', { name: 'Mobile' }) as HTMLInputElement).checked).toBe(false);
  });
});

import { act } from '@testing-library/react';
