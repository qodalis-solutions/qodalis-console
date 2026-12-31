// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { renderSite, unmountSite, ALL, WITH_THEMES } from './test/mount';
import { site } from './test/server';
import { detail, theme, themesOverride } from './test/themesFake';

afterEach(unmountSite);

const WARNING = 'Scripts on this site run on the same address as the Console. Anyone who can add a script here, and the companies whose scripts you add, could act as an administrator who visits the site while signed in. Give the site its own address and keep the Console off it.';
const SHORT = 'Scripts on this site run on the same address as the Console, so they could act as an administrator who visits while signed in.';
const sharing = (extra: Record<string, unknown> = {}) => site('s1', { sharesConsoleAddress: true, ...extra });
const running = (extra: Record<string, unknown> = {}) => site('s1', { sharesConsoleAddress: true, scriptsShareConsole: true, ...extra });

describe('scripts on the Console’s own address', () => {
  it('say so on the Scripts screen, with a link to the Address screen', async () => {
    const ctx = await renderSite('/s1?tab=settings&section=scripts', { sites: [sharing()] }, ALL);
    const note = await screen.findByTestId('share-console-warning');
    expect(note.textContent).toContain(WARNING);
    fireEvent.click(within(note).getByRole('button', { name: 'Give the site its own address' }));
    await waitFor(() => expect(ctx.fake.state.path).toContain('section=address'));
  });

  it('say so on the Plugin blocks screen, the Address screen and, in one line, on the Overview', async () => {
    const packs = (method: string, route: string) => (method === 'GET' && route === '/block-packs' ? json({ items: [], total: 0, page: 1 }) : undefined);
    await renderSite('/s1?tab=settings&section=packs', { sites: [sharing()], override: packs }, ALL);
    expect((await screen.findByTestId('share-console-warning')).textContent).toContain(WARNING);
    unmountSite();
    await renderSite('/s1?tab=settings&section=address', { sites: [sharing()] }, ALL);
    expect((await screen.findByTestId('share-console-warning')).textContent).toContain(WARNING);
  });

  it('say it on the Overview in one line only once such scripts are live', async () => {
    await renderSite('/s1', { sites: [running()] }, ALL);
    expect((await screen.findByTestId('share-console-warning')).textContent).toContain(SHORT);
    unmountSite();
    await renderSite('/s1', { sites: [sharing()] }, ALL);
    await screen.findByRole('region', { name: 'Status' });
    expect(screen.queryByTestId('share-console-warning')).toBeNull();
  });

  it('say nothing when the server says false or does not say', async () => {
    for (const extra of [{ sharesConsoleAddress: false }, { sharesConsoleAddress: undefined }]) {
      await renderSite('/s1?tab=settings&section=scripts', { sites: [site('s1', extra)] }, ALL);
      await screen.findByRole('region', { name: 'Scripts' });
      expect(screen.queryByTestId('share-console-warning')).toBeNull();
      unmountSite();
    }
  });

  it('say it on the Scripts screen before the first script exists, so the decision is made knowing it', async () => {
    await renderSite('/s1?tab=settings&section=scripts', { sites: [sharing()] }, ALL);
    expect((await screen.findByTestId('share-console-warning')).textContent).toContain(WARNING);
  });

  it('are said in the theme trust confirmation for a site that uses the theme and shares the address, with a link to it', async () => {
    const neon = theme('neon', { name: 'Neon', source: 'store', hasScripts: true, scriptsActive: true, version: '2.0.0', trusted: false });
    const ctx = await renderSite('/?view=themes&theme=neon', { sites: [sharing({ name: 'Shop' })], override: themesOverride({ themes: [neon], details: { neon: detail(neon, { sites: [{ id: 's1', name: 'Shop' }] }) } }) }, WITH_THEMES);
    fireEvent.click(await screen.findByRole('switch', { name: 'Trust this theme’s scripts' }));
    const confirm = (await screen.findAllByRole('dialog')).pop()!;
    const note = await within(confirm).findByTestId('share-console-warning');
    expect(note.textContent).toContain(WARNING);
    fireEvent.click(within(note).getByRole('button', { name: 'Give the site its own address' }));
    await waitFor(() => expect(ctx.fake.state.path).toContain('section=address'));
  });
});

describe('the theme trust confirmation with many sites', () => {
  it('lists a few links and says how many more', async () => {
    const neon = theme('neon', { name: 'Neon', source: 'store', hasScripts: true, scriptsActive: true, version: '2.0.0', trusted: false });
    const ids = ['s1', 's2', 's3', 's4', 's5'];
    await renderSite('/?view=themes&theme=neon', { sites: ids.map(id => site(id, { name: `Site ${id}`, sharesConsoleAddress: true })), override: themesOverride({ themes: [neon], details: { neon: detail(neon, { sites: ids.map(id => ({ id, name: `Site ${id}` })) }) } }) }, WITH_THEMES);
    fireEvent.click(await screen.findByRole('switch', { name: 'Trust this theme’s scripts' }));
    const note = await within((await screen.findAllByRole('dialog')).pop()!).findByTestId('share-console-warning');
    expect(within(note).getAllByRole('button')).toHaveLength(3);
    expect(note.textContent).toContain('and 2 more sites');
  });
});

describe('the theme trust warning with more than 100 sites', () => {
  it('does not miss a site past the first page', async () => {
    const neon = theme('neon', { name: 'Neon', source: 'store', hasScripts: true, scriptsActive: true, version: '2.0.0', trusted: false });
    const sites = Array.from({ length: 150 }, (_, i) => site(`s${i + 1}`, { name: `Site ${i + 1}`, sharesConsoleAddress: i + 1 === 130 }));
    await renderSite('/?view=themes&theme=neon', { sites, override: themesOverride({ themes: [neon], details: { neon: detail(neon, { sites: [{ id: 's130', name: 'Site 130' }] }) } }) }, WITH_THEMES);
    fireEvent.click(await screen.findByRole('switch', { name: 'Trust this theme’s scripts' }));
    const note = await within((await screen.findAllByRole('dialog')).pop()!).findByTestId('share-console-warning');
    expect(note.textContent).toContain(WARNING);
    expect(within(note).getAllByRole('button')).toHaveLength(1);
  });
});

describe('Settings → Address: keep the Console off this address', () => {
  const address = (options = {}, permissions = ALL) => renderSite('/s1?tab=settings&section=address', options, permissions);
  const toggle = () => screen.findByRole('switch', { name: 'Keep the Console off this address' }) as Promise<HTMLButtonElement>;
  const save = () => within(screen.getByRole('region', { name: 'Address' })).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
  const puts = (ctx: Awaited<ReturnType<typeof address>>) => ctx.site.calls.filter(c => c.method === 'PUT' && /\/sites\/s1$/.test(c.path));

  it('is disabled with the reason when the site has no host of its own', async () => {
    await address({ sites: [site('s1', { pathPrefix: '/blog' })] });
    const sw = await toggle();
    expect(sw.disabled).toBe(true);
    expect(sw.title).toBe('Give the site an address of its own first (a domain), then you can keep the Console off it.');
  });

  it('is on a site with a host: saves isolateHost with the address form, and Save follows the form', async () => {
    const ctx = await address({ sites: [site('s1', { hosts: ['www.example.com'] })] });
    const sw = await toggle();
    expect(sw.disabled).toBe(false);
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(save().disabled).toBe(true);
    fireEvent.click(sw);
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ isolateHost: true });
  });

  it('says in plain words that the Console must be opened on the other address first (409 would_lock_out)', async () => {
    await address({ sites: [site('s1', { hosts: ['www.example.com'] })], isolateRefusal: 'would_lock_out' });
    fireEvent.click(await toggle());
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    expect(await screen.findByText('You are using the Console through this site’s address. Open the Console on the server’s other address, then turn this on.')).toBeTruthy();
    expect(screen.queryByText(/would_lock_out/)).toBeNull();
  });

  it('says a site without a host needs one (400 on the field)', async () => {
    await address({ sites: [site('s1', { hosts: ['www.example.com'] })], isolateRefusal: 'no_host' });
    fireEvent.click(await toggle());
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    expect(await screen.findByText('Give the site an address of its own first (a domain), then you can keep the Console off it.', { selector: '[role="alert"]' })).toBeTruthy();
  });
});
