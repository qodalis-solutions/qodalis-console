// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { getSiteBuilderExtensions, registerSiteBuilderExtension, type SiteBuilderExtension } from '@qodalis/console-kit';
import { catalog, type Catalog } from '@qodalis/site-engine';
import { applyBuilderExtensions } from './editor/builderExtensions';
import BlockForm from './editor/BlockForm';
import { addBlock } from './editor/model';
import { docOf } from './editor/testing';
import { renderSite, unmountSite, WITH_THEMES } from './test/mount';
import { site } from './test/server';

afterEach(() => {
  unmountSite();
  for (const e of [...getSiteBuilderExtensions()]) registerSiteBuilderExtension(e)();
});

const packBlock = (type = 'weather:forecast'): Catalog['blocks'][number] => ({
  type, title: 'Forecast', category: 'content', source: { kind: 'pack', id: 'weather' }, group: 'Other',
  fields: [{ name: 'city', label: 'City', type: 'string' }, { name: 'units', label: 'Units', type: 'string', default: 'metric' }],
});
const withPack: Catalog = { ...catalog, blocks: [...catalog.blocks, packBlock()] };
const weather = (extra: Partial<SiteBuilderExtension['blocks'][number]> = {}): SiteBuilderExtension => ({
  pack: 'weather', name: 'Weather', blocks: [{ type: 'weather:forecast', label: 'Weather', description: 'City weather', group: 'Weather', defaults: { units: 'imperial' }, script: true, ...extra }],
});

describe('applyBuilderExtensions', () => {
  it('relabels a block the server has from the pack, sets its defaults and script flag, and names the pack', () => {
    const out = applyBuilderExtensions(withPack, [weather()]);
    const def = out.catalog.blocks.find(b => b.type === 'weather:forecast') as Catalog['blocks'][number] & { script?: boolean };
    expect(def.title).toBe('Weather');
    expect(def.description).toBe('City weather');
    expect(def.group).toBe('Weather');
    expect(def.script).toBe(true);
    expect(def.fields.find(f => f.name === 'units')?.default).toBe('imperial');
    expect(out.packNames).toEqual({ weather: 'Weather' });
  });

  it('offers nothing for a pack the server does not have: the catalogue is untouched', () => {
    const out = applyBuilderExtensions(catalog, [weather()]);
    expect(out.catalog).toBe(catalog);
    expect(out.catalog.blocks.some(b => b.type === 'weather:forecast')).toBe(false);
    expect(out.packNames).toEqual({});
  });

  it('ignores a block of the same type that is not from that pack (a theme block cannot be taken over)', () => {
    const themeBlock = { ...packBlock(), source: { kind: 'theme' as const, id: 'weather' } };
    const out = applyBuilderExtensions({ ...catalog, blocks: [...catalog.blocks, themeBlock] }, [weather()]);
    expect(out.catalog.blocks.find(b => b.type === 'weather:forecast')?.title).toBe('Forecast');
  });

  it('uses the registration’s fields only when the server’s definition has none', () => {
    const bare = { ...packBlock(), fields: [] };
    const out = applyBuilderExtensions({ ...catalog, blocks: [...catalog.blocks, bare] }, [weather({ fields: [{ name: 'city', label: 'City', type: 'string' }] })]);
    expect(out.catalog.blocks.find(b => b.type === 'weather:forecast')?.fields.map(f => f.name)).toEqual(['city']);
  });

  it('collects custom inspectors by block type', () => {
    const Inspector = () => null;
    expect(applyBuilderExtensions(withPack, [weather({ Inspector })]).inspectors.get('weather:forecast')).toBe(Inspector);
  });
});

describe('adding an own block', () => {
  it('makes it from its catalogue entry: the defaults of its fields, a fresh id', () => {
    const { catalog: cat } = applyBuilderExtensions(withPack, [weather()]);
    const { doc, id } = addBlock(docOf(), cat, 'weather:forecast');
    expect(id).not.toBe('');
    expect(doc.blocks.at(-1)).toMatchObject({ id, type: 'weather:forecast', settings: { units: 'imperial' } });
  });
  it('still refuses a type nobody knows', () => {
    expect(addBlock(docOf(), catalog, 'nope:block').id).toBe('');
  });
});

describe('BlockForm with a custom inspector', () => {
  it('shows the extension’s component instead of the generated fields', () => {
    const changes: Array<Record<string, unknown>> = [];
    const def = applyBuilderExtensions(withPack, [weather()]).catalog.blocks.find(b => b.type === 'weather:forecast')!;
    render(
      <BlockForm
        siteId="s1" block={{ id: 'b1', type: 'weather:forecast', settings: { city: 'Oslo' } }} definition={def} onChange={p => changes.push(p)}
        inspector={({ settings, onChange }) => <button type="button" onClick={() => onChange({ city: 'Rome' })}>Pick a city ({String(settings.city)})</button>}
      />,
    );
    expect(screen.queryByLabelText(/City/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pick a city (Oslo)' }));
    expect(changes).toEqual([{ city: 'Rome' }]);
  });
});

describe('the block picker', () => {
  const server = (blocks: Catalog['blocks']) => ({ sites: [site('s1', { homePageId: 'p1' })], override: (m: string, r: string) => (m === 'GET' && r === '/catalog' ? json({ ...catalog, blocks: [...catalog.blocks, ...blocks] }) : undefined) });

  it('lists a registered block under the pack’s name when the server has the pack', async () => {
    registerSiteBuilderExtension(weather());
    await renderSite('/s1/pages/p1', server([packBlock()]), WITH_THEMES);
    fireEvent.click(await screen.findByRole('tab', { name: 'Blocks' }));
    const group = within(await screen.findByRole('group', { name: 'From Weather' }));
    expect(group.getByRole('button', { name: 'Weather' })).toBeTruthy();
  });

  it('does not offer it when the server has no such pack', async () => {
    registerSiteBuilderExtension(weather());
    await renderSite('/s1/pages/p1', server([]), WITH_THEMES);
    fireEvent.click(await screen.findByRole('tab', { name: 'Blocks' }));
    await screen.findByRole('group', { name: 'Layout' });
    expect(screen.queryByRole('group', { name: 'From Weather' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Weather/ })).toBeNull();
  });

  it('adds the block with its defaults and shows the script hint, then the generic inspector fields', async () => {
    registerSiteBuilderExtension(weather());
    await renderSite('/s1/pages/p1', server([packBlock()]), WITH_THEMES);
    fireEvent.click(await screen.findByRole('tab', { name: 'Blocks' }));
    fireEvent.click(await within(await screen.findByRole('group', { name: 'From Weather' })).findByRole('button', { name: 'Weather' }));
    expect(await screen.findByText(/script runs in the preview and on the site/)).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText('City')).toBeTruthy());
    expect((screen.getByLabelText('Units') as HTMLInputElement).value).toBe('imperial');
  });
});
