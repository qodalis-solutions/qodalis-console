// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { renderSite, unmountSite, ALL } from './test/mount';
import { runsScripts, scriptPackIds, type BlockPackItem } from './packsApi';

afterEach(unmountSite);

const pack = (id: string, extra: Partial<BlockPackItem> = {}): BlockPackItem => ({ id, name: id[0].toUpperCase() + id.slice(1), plugin: id, blocks: [{ type: `${id}:one`, name: 'One' }], scripts: 0, publicRoutes: [], warnings: [], ...extra });

const open = (items: BlockPackItem[], permissions = ALL) => {
  const calls: Array<{ method: string; route: string; body: unknown }> = [];
  const override = (method: string, route: string, body: unknown, query: URLSearchParams) => {
    if (route === '/block-packs' && method === 'GET') return json({ items, total: items.length, page: Number(query.get('page') ?? 1) });
    const m = route.match(/^\/block-packs\/([^/]+)\/(disable|enable)$/);
    if (m && method === 'POST') {
      calls.push({ method, route, body });
      const found = items.find(p => p.id === m[1])!;
      found.disabled = m[2] === 'disable';
      return json(found);
    }
    return undefined;
  };
  return renderSite('/s1?tab=settings&section=packs', { override }, permissions).then(r => ({ ...r, calls }));
};

describe('the pack helpers', () => {
  it('know which packs run scripts', () => {
    expect(runsScripts(pack('a', { scripts: 2 }))).toBe(true);
    expect(runsScripts(pack('a', { scripts: ['x.js'] }))).toBe(true);
    expect(runsScripts(pack('a', { scripts: true }))).toBe(true);
    expect(runsScripts(pack('a', { scripts: 0 }))).toBe(false);
    expect(runsScripts(pack('a', { scripts: [] }))).toBe(false);
    expect(runsScripts(pack('a', { scripts: undefined }))).toBe(false);
    expect([...scriptPackIds([pack('weather', { scripts: 1 }), pack('plain')])]).toEqual(['weather']);
  });
});

describe('Settings → Plugin blocks', () => {
  it('lists each pack with its plugin, its blocks and a badge when it runs scripts for visitors', async () => {
    await open([pack('weather', { name: 'Weather', plugin: 'weather', scripts: 1, blocks: [{ type: 'weather:forecast', name: 'Weather' }] }), pack('plain', { blocks: [{ type: 'plain:a', name: 'A' }, { type: 'plain:b', name: 'B' }] })]);
    const row = (await screen.findByText('Weather', { selector: 'span.font-medium' })).closest('tr') as HTMLElement;
    expect(within(row).getByText('Runs scripts for visitors')).toBeTruthy();
    const plain = screen.getByText('Plain', { selector: 'span.font-medium' }).closest('tr') as HTMLElement;
    expect(within(plain).queryByText('Runs scripts for visitors')).toBeNull();
    expect(within(plain).getByText('A, B')).toBeTruthy();
    // read-only: no switch while the server does not offer one
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(within(row).getByText('Available')).toBeTruthy();
  });

  it('says so when no plugin gives blocks', async () => {
    await open([]);
    expect(await screen.findByText('No plugin gives blocks yet')).toBeTruthy();
  });

  it('has a switch when the server offers one, and sends the choice through the one API function', async () => {
    const { calls } = await open([pack('weather', { disabled: false })]);
    const toggle = await screen.findByRole('switch', { name: 'Use the blocks of Weather on this server' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    await waitFor(() => expect(calls.map(c => `${c.method} ${c.route}`)).toEqual(['POST /block-packs/weather/disable']));
    fireEvent.click(await screen.findByRole('switch', { name: 'Use the blocks of Weather on this server' }));
    await waitFor(() => expect(calls.map(c => c.route)).toEqual(['/block-packs/weather/disable', '/block-packs/weather/enable']));
  });

  it('is read-only, with the reason, without site:admin', async () => {
    await open([pack('weather', { disabled: false })], ['site:read']);
    const toggle = (await screen.findByRole('switch', { name: 'Use the blocks of Weather on this server' })) as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    expect((await screen.findByTestId('packs-readonly')).textContent).toBe('Only an administrator of the site can switch plugin blocks on or off.');
  });
});
