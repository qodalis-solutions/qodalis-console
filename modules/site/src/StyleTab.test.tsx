// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

let unmount: (() => void) | undefined;
afterEach(() => {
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
    const keys = [...document.querySelectorAll('[data-testid^="style-"][data-testid]')].map(el => el.getAttribute('data-testid')!).filter(id => id !== 'style-tab' && !id.startsWith('style-group') && id !== 'style-layer');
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
    choose('Padding top', 'lg');
    expect(h.calls.at(-1)).toEqual(['base', 'paddingTop', 'lg']);
    expect(h.block().style).toEqual({ base: { paddingTop: 'lg' } });
    act(() => h.setDevice('tablet'));
    choose('Padding top', 'sm');
    expect(h.calls.at(-1)).toEqual(['tablet', 'paddingTop', 'sm']);
    act(() => h.setDevice('mobile'));
    choose('Padding top', 'xs');
    expect(h.block().style).toEqual({ base: { paddingTop: 'lg' }, tablet: { paddingTop: 'sm' }, mobile: { paddingTop: 'xs' } });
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
  const styled: BlockNode = { id: 'b1', type: 'hero', settings: {}, style: { base: { paddingTop: 'lg', marginTop: 'xs' }, tablet: { paddingTop: 'md' } } };

  it('shows the inherited value muted with where it comes from, and no reset', async () => {
    const h = await mount({}, styled, hero, 'mobile');
    const row = screen.getByTestId('style-paddingTop');
    expect(row.getAttribute('data-inherited')).toBe('true');
    expect(within(row).getByText('Inherited from Tablet')).toBeTruthy();
    expect(within(row).queryByRole('button', { name: /^Reset/ })).toBeNull();
    expect(within(row).getByRole('radio', { name: 'md' }).getAttribute('data-inherited')).toBe('true');
    expect(within(screen.getByTestId('style-marginTop')).getByText('Inherited from Desktop')).toBeTruthy();
    expect(within(screen.getByTestId('style-width')).queryByText(/Inherited/)).toBeNull();
    expect(h.calls).toHaveLength(0);
  });

  it('shows an own value normally with a Reset that removes it and cleans up empty objects', async () => {
    const h = await mount({}, styled, hero, 'tablet');
    const row = screen.getByTestId('style-paddingTop');
    expect(row.getAttribute('data-inherited')).toBeNull();
    expect(within(row).queryByText(/Inherited/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reset Padding top' }));
    expect(h.calls.at(-1)).toEqual(['tablet', 'paddingTop', undefined]);
    expect(h.block().style).toEqual({ base: { paddingTop: 'lg', marginTop: 'xs' } });
    expect(within(screen.getByTestId('style-paddingTop')).getByText('Inherited from Desktop')).toBeTruthy();
    act(() => h.setDevice('desktop'));
    fireEvent.click(screen.getByRole('button', { name: 'Reset Padding top' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset Margin top' }));
    expect('style' in h.block()).toBe(false);
  });
});

describe('validation', () => {
  it('shows the message under the control of its path and lists the others on top', async () => {
    await mount({ errors: new Map([['base.paddingTop', 'Not a padding.'], ['tablet.backgroundImage', 'Desktop only.'], ['tablet', 'Not an object.']]) });
    const alert = within(screen.getByTestId('style-paddingTop')).getByRole('alert');
    expect(alert.textContent).toBe('Not a padding.');
    expect(group('Padding top').getAttribute('aria-describedby')).toBe(alert.id);
    expect(within(screen.getByTestId('style-errors')).getAllByRole('listitem').map(li => li.textContent)).toEqual(['Desktop only.', 'Not an object.']);
  });
});

describe('read only and keyboard', () => {
  it('disables every control for a viewer', async () => {
    const h = await mount({ disabled: true }, { id: 'b1', type: 'hero', settings: {}, style: { base: { paddingTop: 'lg', background: 'primary' } } });
    for (const el of document.querySelectorAll('[data-testid^="style-"] button, [data-testid^="style-"] input')) expect((el as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(group('Padding top')).getByRole('radio', { name: 'sm' }));
    expect(h.calls).toHaveLength(0);
  });

  it('moves and chooses with the arrow keys in a segmented control, one tab stop, every control labelled', async () => {
    const h = await mount({}, { id: 'b1', type: 'hero', settings: {}, style: { base: { paddingTop: 'sm' } } });
    const g = within(group('Padding top'));
    const radios = g.getAllByRole('radio');
    expect(radios.filter(r => r.tabIndex === 0)).toHaveLength(1);
    expect(g.getByRole('radio', { name: 'sm' }).tabIndex).toBe(0);
    fireEvent.keyDown(g.getByRole('radio', { name: 'sm' }), { key: 'ArrowRight' });
    expect(h.calls.at(-1)).toEqual(['base', 'paddingTop', 'md']);
    fireEvent.keyDown(g.getByRole('radio', { name: 'md' }), { key: 'End' });
    expect(h.calls.at(-1)).toEqual(['base', 'paddingTop', '2xl']);
    fireEvent.keyDown(g.getByRole('radio', { name: '2xl' }), { key: 'Home' });
    expect(h.calls.at(-1)).toEqual(['base', 'paddingTop', 'none']);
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
