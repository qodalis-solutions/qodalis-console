// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { renderSite, unmountSite, WITH_THEMES } from './test/mount';
import { storeTheme, themesOverride, type ThemesFake } from './test/themesFake';

afterEach(unmountSite);

const open = (fake: ThemesFake, path = '/?view=themes&tab=store') => renderSite(path, { override: themesOverride({ themes: [], ...fake }) }, WITH_THEMES);
const card = async (title: string) => (await screen.findByRole('heading', { name: title })).closest('li') as HTMLElement;
const notices = (fake: { state: { notices: Array<{ message: string }> } }) => fake.state.notices.map(n => n.message);
const calls = (s: Awaited<ReturnType<typeof renderSite>>['site'], method: string, part: string) => s.calls.filter(c => c.method === method && c.path.includes(part));

describe('the Store tab of the Themes screen', () => {
  it('is reached from the Installed/Store tabs and lists a card per store theme: title, version, publisher with the verified mark, downloads, counts', async () => {
    const { fake } = await open({ store: [storeTheme('@pixel/harbor', { title: 'Harbor', official: true, downloads: { weekly: 120 } }), storeTheme('plain', { title: 'Plain', publisher: { name: 'Solo', verified: false } })] }, '/?view=themes');
    fireEvent.click(await screen.findByRole('tab', { name: 'Store' }));
    expect(fake.state.path).toContain('tab=store');
    const harbor = await card('Harbor');
    expect(harbor.textContent).toContain('Version 1.0.0');
    expect(harbor.textContent).toContain('by Pixel Co');
    expect(harbor.textContent).toContain('120 downloads this week');
    expect(harbor.textContent).toContain('Official');
    expect(harbor.textContent).toContain('Pages 3 · Sections 2 · Blocks 1');
    expect(within(harbor).getByRole('img', { name: 'Verified publisher' })).toBeTruthy();
    expect(within(await card('Plain')).queryByRole('img', { name: 'Verified publisher' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Installed' }));
    expect(await screen.findByText('No themes installed yet')).toBeTruthy();
  });

  it('installs a theme without scripts straight away and reloads the list', async () => {
    const { site, fake } = await open({ store: [storeTheme('@pixel/harbor', { title: 'Harbor' })] });
    fireEvent.click(within(await card('Harbor')).getByRole('button', { name: 'Install Harbor' }));
    await waitFor(() => expect(notices(fake)).toContain('Theme harbor 1.0.0 is installed.'));
    const post = calls(site, 'POST', '/themes/store/install')[0];
    expect(post.body).toMatchObject({ name: '@pixel/harbor', version: '1.0.0' });
    await waitFor(() => expect(calls(site, 'GET', '/themes/store').length).toBeGreaterThan(1));
  });

  it('says before installing whether the scripts were reviewed by the store or run sandboxed, and installs only after the confirmation', async () => {
    const scripted = (reviewed: boolean) => storeTheme('@pixel/neon', { title: 'Neon', theme: { id: 'neon', hasScripts: true, scriptsReviewed: reviewed } });
    const { site } = await open({ store: [scripted(false)] });
    const neon = await card('Neon');
    expect(within(neon).getByTestId('store-scripts').textContent).toContain('has not reviewed');
    fireEvent.click(within(neon).getByRole('button', { name: 'Install Neon' }));
    let dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('run sandboxed until an administrator trusts the theme');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls(site, 'POST', '/themes/store/install')).toHaveLength(0);
    unmountSite();
    const second = await open({ store: [scripted(true)] });
    fireEvent.click(within(await card('Neon')).getByRole('button', { name: 'Install Neon' }));
    dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('reviewed by the Plugin store: they run on your sites');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Install theme' }));
    await waitFor(() => expect(calls(second.site, 'POST', '/themes/store/install')).toHaveLength(1));
  });

  it('shows what is installed, offers an update only when there is one, and updates by the theme id', async () => {
    const { site, fake } = await open({ store: [storeTheme('@pixel/harbor', { title: 'Harbor', installed: { version: '1.0.0', id: 'harbor' }, update: true, latest: '1.2.0', version: '1.2.0' }), storeTheme('@pixel/calm', { title: 'Calm', installed: { version: '1.0.0', id: 'calm' } })] });
    const harbor = await card('Harbor');
    expect(harbor.textContent).toContain('Installed 1.0.0');
    expect(within(harbor).queryByRole('button', { name: /^Install/ })).toBeNull();
    const calm = await card('Calm');
    expect(within(calm).queryByRole('button')).toBeNull();
    fireEvent.click(within(harbor).getByRole('button', { name: 'Update to 1.2.0' }));
    await waitFor(() => expect(calls(site, 'POST', '/themes/harbor/update')).toHaveLength(1));
    await waitFor(() => expect(notices(fake)).toContain('Harbor is already up to date.'));
  });

  it('shows the reason and disables Install for an incompatible theme', async () => {
    await open({ store: [storeTheme('@pixel/future', { title: 'Future', compatible: false, reason: 'needs site theme API 2' })] });
    const future = await card('Future');
    expect(within(future).getByTestId('store-incompatible').textContent).toBe('Not compatible with this server: needs site theme API 2');
    expect((within(future).getByRole('button', { name: 'Install Future' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('explains a refused install with the server’s reason and keeps the card', async () => {
    const { fake } = await open({ store: [storeTheme('@pixel/harbor', { title: 'Harbor' })], storeInstall: json({ error: 'x', code: 'integrity_mismatch' }, 502) });
    fireEvent.click(within(await card('Harbor')).getByRole('button', { name: 'Install Harbor' }));
    await waitFor(() => expect(notices(fake).join()).toMatch(/Harbor could not be installed: The downloaded theme does not match/));
    expect((within(await card('Harbor')).getByRole('button', { name: 'Install Harbor' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('has an empty state, a "no match" for a search, and the search and page in the address', async () => {
    await open({ store: [] });
    expect(await screen.findByText('The Plugin store has no themes yet')).toBeTruthy();
    unmountSite();
    await open({ store: [storeTheme('a', { title: 'Alpha' })] }, '/?view=themes&tab=store&q=zzz');
    expect(await screen.findByText(/No theme of the Plugin store matches “zzz”/)).toBeTruthy();
  });

  it('has an empty state with Retry when the store is not available, for both reasons', async () => {
    const down = (reason: string) => json({ error: 'x', code: 'store_unavailable', reason }, 503);
    const { site } = await open({ store: down('unreachable') });
    expect(await screen.findByText('The Plugin store cannot be reached')).toBeTruthy();
    const before = calls(site, 'GET', '/themes/store').length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(calls(site, 'GET', '/themes/store').length).toBeGreaterThan(before));
    unmountSite();
    await open({ store: down('not_configured') });
    expect(await screen.findByText('No Plugin store is set up')).toBeTruthy();
  });

  it('shows a cover only from an https address, and dots for the schemes or the theme’s colours', async () => {
    await open({ store: [storeTheme('a', { title: 'Alpha', theme: { id: 'a', cover: 'https://store.example/a.png', schemes: [{ id: 'dark', name: 'Dark', primary: '#111', background: '#000' }, { id: 'light', name: 'Light', primary: '#eee', background: '#fff' }] } }), storeTheme('b', { title: 'Beta', theme: { id: 'b', cover: 'javascript:alert(1)', colors: { primary: '#f00', background: '#fff' } } })] });
    const a = await card('Alpha');
    expect((a.querySelector('img') as HTMLImageElement).src).toBe('https://store.example/a.png');
    expect(within(a).getByTestId('scheme-dots').children).toHaveLength(2);
    const b = await card('Beta');
    expect(b.querySelector('img')).toBeNull();
    expect(within(b).getByTestId('scheme-dots').children).toHaveLength(1);
  });
});
