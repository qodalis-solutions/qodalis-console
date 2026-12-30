// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { getSiteBuilderExtensions, registerSiteBuilderExtension, useSiteBuilderExtensions } from './siteBuilder';

afterEach(() => {
  cleanup();
  for (const e of [...getSiteBuilderExtensions()]) registerSiteBuilderExtension(e)();
});

const ext = (pack: string, label = 'Block') => ({ pack, blocks: [{ type: `${pack}:b`, label }] });

describe('registerSiteBuilderExtension', () => {
  it('registers a pack, replaces it by id and removes it with the returned function', () => {
    const off = registerSiteBuilderExtension(ext('weather', 'One'));
    expect(getSiteBuilderExtensions().map(e => e.blocks[0].label)).toEqual(['One']);
    registerSiteBuilderExtension(ext('weather', 'Two'));
    expect(getSiteBuilderExtensions().map(e => e.blocks[0].label)).toEqual(['Two']);
    off(); // the first registration was replaced: removing it does nothing
    expect(getSiteBuilderExtensions()).toHaveLength(1);
    registerSiteBuilderExtension(ext('store'))();
    expect(getSiteBuilderExtensions().map(e => e.pack)).toEqual(['weather']);
  });

  it('keeps one registry for every copy of the module (it lives on globalThis)', () => {
    registerSiteBuilderExtension(ext('weather'));
    const registry = (globalThis as unknown as Record<symbol, { list: unknown[] }>)[Symbol.for('qodalis.console.siteBuilderExtensions')];
    expect(registry.list).toHaveLength(1);
  });

  it('tells a mounted component when one is registered or removed', () => {
    function List() {
      return <p data-testid="packs">{useSiteBuilderExtensions().map(e => e.pack).join(',')}</p>;
    }
    render(<List />);
    expect(screen.getByTestId('packs').textContent).toBe('');
    let off = () => {};
    act(() => {
      off = registerSiteBuilderExtension(ext('weather'));
    });
    expect(screen.getByTestId('packs').textContent).toBe('weather');
    act(() => off());
    expect(screen.getByTestId('packs').textContent).toBe('');
  });
});
