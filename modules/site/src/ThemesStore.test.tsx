// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { renderSite, unmountSite, WITH_THEMES } from './test/mount';
import { detail, storeTheme, theme, themesOverride, type ThemesFake } from './test/themesFake';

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
    expect(neon.textContent).toContain('Contains scripts');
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

describe('store themes that are installed', () => {
  const openInstalled = (fake: ThemesFake, permissions = WITH_THEMES, path = '/?view=themes') => renderSite(path, { override: themesOverride(fake) }, permissions);

  it('marks an installed theme that has an update and offers "Update to" in its menu', async () => {
    const { site, fake } = await openInstalled({ themes: [theme('harbor', { name: 'Harbor', source: 'store', update: { version: '1.3.0' } }), theme('plain', { name: 'Plain' })] });
    const harbor = (await screen.findByRole('button', { name: 'Open Harbor' })).closest('li') as HTMLElement;
    expect(harbor.textContent).toContain('Update available: 1.3.0');
    expect((await screen.findByRole('button', { name: 'Open Plain' })).closest('li')!.textContent).not.toContain('Update available');
    expect(within(harbor).getByRole('button', { name: 'Update to 1.3.0' })).toBeTruthy();
    fireEvent.click(within(harbor).getByRole('button', { name: 'More actions for Harbor' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Update to 1.3.0' }));
    await waitFor(() => expect(calls(site, 'POST', '/themes/harbor/update')).toHaveLength(1));
    await waitFor(() => expect(notices(fake)).toContain('Harbor is already up to date.'));
  });

  const scripted = (extra: Partial<ReturnType<typeof theme>> = {}) => theme('neon', { name: 'Neon', source: 'store', hasScripts: true, scriptsActive: true, version: '2.0.0', trusted: false, ...extra });
  const details = async (fake: ThemesFake, permissions = WITH_THEMES) => {
    const ctx = await openInstalled(fake, permissions, '/?view=themes&theme=neon');
    return { ...ctx, dialog: await screen.findByRole('dialog') };
  };

  it('lets an administrator trust the scripts of a store theme after a confirmation that says what it means, sending the version looked at', async () => {
    const { site, fake, dialog } = await details({ themes: [scripted()] });
    expect((await within(dialog).findByTestId('trust-state')).dataset.state).toBe('sandboxed');
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Trust this theme’s scripts' }));
    const confirm = (await screen.findAllByRole('dialog')).pop()!;
    expect(confirm.textContent).toContain('JavaScript on your visitors’ pages with the site’s own origin');
    expect(confirm.textContent).toContain('only to the scripts of version 2.0.0');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Trust scripts' }));
    await waitFor(() => expect(calls(site, 'POST', '/themes/neon/trust')).toHaveLength(1));
    expect(calls(site, 'POST', '/themes/neon/trust')[0].body).toEqual({ trusted: true, version: '2.0.0' });
    await waitFor(() => expect(notices(fake)).toContain('The scripts of Neon are now trusted.'));
    await waitFor(() => expect(within(dialog).getByTestId('trust-state').dataset.state).toBe('admin'));
  });

  it('sends the integrity of the theme on screen with the trust decision, when the item has one', async () => {
    const { site, dialog } = await details({ themes: [scripted({ integrity: 'sha512-abc' })] });
    fireEvent.click(await within(dialog).findByRole('switch', { name: 'Trust this theme’s scripts' }));
    fireEvent.click(within((await screen.findAllByRole('dialog')).pop()!).getByRole('button', { name: 'Trust scripts' }));
    await waitFor(() => expect(calls(site, 'POST', '/themes/neon/trust')[0]?.body).toEqual({ trusted: true, version: '2.0.0', integrity: 'sha512-abc' }));
  });

  it('sends nothing when the confirmation is cancelled', async () => {
    const { site, dialog } = await details({ themes: [scripted()] });
    fireEvent.click(await within(dialog).findByRole('switch', { name: 'Trust this theme’s scripts' }));
    const confirm = (await screen.findAllByRole('dialog')).pop()!;
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1));
    expect(calls(site, 'POST', '/trust')).toHaveLength(0);
  });

  it('shows the trust state but disables the switch without site:admin, and shows the section only for store themes with scripts', async () => {
    const { dialog } = await details({ themes: [scripted({ trusted: true, trust: { givenBy: 'store', storeReviewed: true } })] }, ['site:read', 'site:design', 'site:themes']);
    expect((await within(dialog).findByTestId('trust-state')).dataset.state).toBe('reviewed');
    expect((within(dialog).getByRole('switch', { name: 'Trust this theme’s scripts' }) as HTMLInputElement).disabled).toBe(true);
    unmountSite();
    const upload = await details({ themes: [scripted({ source: 'upload' })] });
    await within(upload.dialog).findByText(/This theme has a script/);
    expect(within(upload.dialog).queryByTestId('trust-state')).toBeNull();
  });

  it('says why a trust change was refused', async () => {
    const { fake, dialog } = await details({ themes: [scripted()], storeTrust: json({ error: 'x', code: 'theme_changed' }, 409) });
    fireEvent.click(await within(dialog).findByRole('switch', { name: 'Trust this theme’s scripts' }));
    fireEvent.click(within((await screen.findAllByRole('dialog')).pop()!).getByRole('button', { name: 'Trust scripts' }));
    await waitFor(() => expect(notices(fake).join()).toContain('The trust of Neon could not be changed: This theme changed meanwhile'));
  });

  it('says which of the four states holds, from who gave the trust, and tolerates missing fields', async () => {
    const cases: Array<[string, Partial<ReturnType<typeof theme>>]> = [
      ['reviewed', { trusted: true, trust: { givenBy: 'store' } }],
      ['admin', { trusted: true, trust: { givenBy: 'admin' } }],
      ['denied', { trusted: false, trust: { givenBy: 'admin' } }],
      ['sandboxed', { trusted: false }],
      ['admin', { trusted: true, trust: { storeReviewed: true } }],
      ['sandboxed', { trusted: false, trust: { storeReviewed: true } }],
      ['admin', { trusted: true }],
    ];
    for (const [state, extra] of cases) {
      const { dialog } = await details({ themes: [scripted(extra)] });
      expect((await within(dialog).findByTestId('trust-state')).dataset.state).toBe(state);
      unmountSite();
    }
  });

  it('adds a quiet note when the store has not confirmed its review, tolerating a bad date', async () => {
    const trusted = (since: string) => scripted({ trusted: true, trust: { givenBy: 'store', unconfirmedSince: since } });
    const { dialog } = await details({ themes: [trusted('2026-12-20T10:00:00Z')] });
    const note = (await within(dialog).findByTestId('trust-unconfirmed')).textContent ?? '';
    expect(note).toContain('has not confirmed this review since');
    expect(within(dialog).getByTestId('trust-state').dataset.state).toBe('reviewed');
    unmountSite();
    const bad = await details({ themes: [trusted('not a date')] });
    await within(bad.dialog).findByTestId('trust-state');
    expect(within(bad.dialog).queryByTestId('trust-unconfirmed')).toBeNull();
    unmountSite();
    const admin = await details({ themes: [scripted({ trusted: true, trust: { givenBy: 'admin', unconfirmedSince: '2026-12-20T10:00:00Z' } })] });
    await within(admin.dialog).findByTestId('trust-state');
    expect(within(admin.dialog).queryByTestId('trust-unconfirmed')).toBeNull();
  });

  it('reads the store’s review, its withdrawal and the not-trusted case from the record', async () => {
    const note = async (extra: Partial<ReturnType<typeof theme>>) => {
      const { dialog } = await details({ themes: [scripted(extra)] });
      await within(dialog).findByTestId('trust-state');
      const out = { state: within(dialog).getByTestId('trust-state').dataset.state, withdrew: within(dialog).queryByTestId('trust-withdrew')?.textContent ?? null, notTrusted: within(dialog).queryByTestId('trust-store-reviewed') !== null };
      unmountSite();
      return out;
    };
    // reviewed but this server does not trust it (store on http): sandboxed, with its own note, never "reviewed" as the state
    expect(await note({ trusted: false, trust: { storeReviewed: true } })).toEqual({ state: 'sandboxed', withdrew: null, notTrusted: true });
    // withdrawn: the note names the date and the other note is not added
    const withdrawn = await note({ trusted: false, trust: { givenBy: 'store', storeReviewed: true, withdrawnAt: '2026-12-29T10:00:00Z' } });
    expect(withdrawn.state).toBe('sandboxed');
    expect(withdrawn.withdrew).toMatch(/^The Plugin store withdrew its review on /);
    expect(withdrawn.notTrusted).toBe(false);
    // nothing is guessed from givenBy: no date, no withdrawal
    expect((await note({ trusted: false, trust: { givenBy: 'store' } })).withdrew).toBeNull();
    // a bad date says nothing
    expect((await note({ trusted: false, trust: { withdrawnAt: 'x' } })).withdrew).toBeNull();
    // trusted by the store: reviewed, no notes
    expect(await note({ trusted: true, trust: { givenBy: 'store', storeReviewed: true } })).toEqual({ state: 'reviewed', withdrew: null, notTrusted: false });
  });

  it('shows only what the record says: the exact record of an untrusted install over the http store, with and without the decision fields', async () => {
    const record = { givenBy: 'store' as const, unconfirmedSince: null, publisher: 'x', verified: true, storeReviewed: true, withdrawnAt: null, by: 'root', at: '2026-12-31T03:58:40.328Z' };
    for (const trust of [record, { ...record, givenBy: undefined, by: undefined, at: undefined }]) {
      const { dialog } = await details({ themes: [scripted({ trusted: false, trust })] });
      const state = await within(dialog).findByTestId('trust-state');
      expect(state.dataset.state).toBe('sandboxed');
      expect(state.textContent).toBe('Nobody has vouched for its scripts yet, so they run sandboxed.');
      expect(within(dialog).getByTestId('trust-store-reviewed').textContent).toBe('Reviewed by the Plugin store, but not trusted on this server (the store is not reached over https).');
      expect(within(dialog).queryByTestId('trust-withdrew')).toBeNull();
      expect(within(dialog).queryByTestId('trust-by')).toBeNull();
      expect(within(dialog).queryByTestId('trust-unconfirmed')).toBeNull();
      unmountSite();
    }
  });
});

describe('the script files in the install confirmation', () => {
  it('lists the file names and sizes of a scripted store theme', async () => {
    await renderSite('/?view=themes&tab=store', { override: themesOverride({ themes: [], store: [storeTheme('@pixel/neon', { title: 'Neon', theme: { id: 'neon', hasScripts: true, scriptsReviewed: true, scripts: [{ path: 'js/theme.js', sha256: 'ab', size: 2048 }, { path: 'js/extra.js' }] } })] }) }, WITH_THEMES);
    fireEvent.click(within(await card('Neon')).getByRole('button', { name: 'Install Neon' }));
    const files = within(await screen.findByRole('dialog')).getByTestId('store-script-files');
    expect(within(files).getAllByRole('listitem').map(li => li.textContent)).toEqual(['js/theme.js (2.0 KB)', 'js/extra.js']);
  });
});

describe('browser-pass fixes', () => {
  it('shows a cover from http only on this machine, https elsewhere', async () => {
    const cover = (c: string) => storeTheme(`p${c.length}`, { title: `T${c.length}`, theme: { id: 'x', cover: c } });
    const urls = ['http://localhost:18147/a.png', 'http://127.0.0.1:1/a.png', 'http://[::1]:1/a.png', 'http://store.example/a.png', 'https://store.example/a.png', 'http://localhost.evil.example/a.png'];
    await renderSite('/?view=themes&tab=store', { override: themesOverride({ themes: [], store: urls.map(cover) }) }, WITH_THEMES);
    const shown = await Promise.all(urls.map(async u => !!(await card(`T${u.length}`)).querySelector('img')));
    expect(shown).toEqual([true, true, true, false, true, false]);
  });

  it('says what THIS server will do with reviewed scripts (willTrustScripts), on the card and in the confirmation', async () => {
    const item = (will: boolean | undefined) => storeTheme('@pixel/summit', { title: 'Summit', willTrustScripts: will, theme: { id: 'summit', hasScripts: true, scriptsReviewed: true } });
    await renderSite('/?view=themes&tab=store', { override: themesOverride({ themes: [], store: [item(false)] }) }, WITH_THEMES);
    const c = await card('Summit');
    expect(within(c).getByTestId('store-scripts').textContent).toContain('does not reach the store over https');
    fireEvent.click(within(c).getByRole('button', { name: 'Install Summit' }));
    expect((await screen.findByRole('dialog')).textContent).toContain('does not reach the store over https');
    unmountSite();
    for (const will of [true, undefined]) {
      await renderSite('/?view=themes&tab=store', { override: themesOverride({ themes: [], store: [item(will)] }) }, WITH_THEMES);
      expect((await within(await card('Summit')).findByTestId('store-scripts')).textContent).toContain('they run on your sites');
      unmountSite();
    }
  });

  it('is one Scripts section in the details of a store theme (no second "script" sentence), and shows by/at only when someone gave the trust', async () => {
    const scripted = theme('neon', { name: 'Neon', source: 'store', hasScripts: true, scriptsActive: true, version: '2.0.0', trusted: false, trust: { by: 'root', at: '2026-12-30T10:00:00Z' } });
    await renderSite('/?view=themes&theme=neon', { override: themesOverride({ themes: [scripted] }) }, WITH_THEMES);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByTestId('trust-state');
    expect(within(dialog).getAllByRole('region', { name: 'Script' })).toHaveLength(1);
    expect(within(dialog).queryByTestId('script-state')).toBeNull();
    expect(within(dialog).queryByTestId('trust-by')).toBeNull();
    unmountSite();
    await renderSite('/?view=themes&theme=neon', { override: themesOverride({ themes: [{ ...scripted, trusted: true, trust: { givenBy: 'admin', by: 'root', at: '2026-12-30T10:00:00Z' } }] }) }, WITH_THEMES);
    expect((await within(await screen.findByRole('dialog')).findByTestId('trust-by')).textContent).toMatch(/^Decided by root, /);
  });
});

describe('pictures of themes', () => {
  const open = (store: ReturnType<typeof storeTheme>[]) => renderSite('/?view=themes&tab=store', { override: themesOverride({ themes: [], store }) }, WITH_THEMES);

  it('loads a cover that is an address of this server with the sign-in, like the installed themes do', async () => {
    const { site } = await open([storeTheme('a', { title: 'Alpha', theme: { id: 'a', cover: '/api/v1/qd/site/themes/a/files/screenshots/cover.png' } })]);
    const img = await waitFor(() => { const i = (screen.getByRole('heading', { name: 'Alpha' }).closest('li') as HTMLElement).querySelector('img'); expect(i).toBeTruthy(); return i as HTMLImageElement; }, { timeout: 5000 }); // the picture is read through a request and a FileReader: a busy runner needs more than the default second
    expect(img.src.startsWith('data:')).toBe(true);
    expect(site.calls.some(c => c.path.includes('/themes/a/files/screenshots/cover.png'))).toBe(true);
  });

  it('shows "No picture" instead of the broken-image icon when a picture cannot be shown', async () => {
    await open([
      storeTheme('a', { title: 'Alpha', theme: { id: 'a', cover: 'https://store.example/a.png' } }),
      storeTheme('b', { title: 'Beta', theme: { id: 'b', cover: 'http://store.example/b.png' } }),
    ]);
    const alpha = await card('Alpha');
    const img = alpha.querySelector('img') as HTMLImageElement;
    expect(img).toBeTruthy();
    fireEvent.error(img);
    await waitFor(() => expect(alpha.querySelector('img')).toBeNull());
    expect(alpha.textContent).toContain('No picture');
    expect((await card('Beta')).textContent).toContain('No picture');
  });
});

describe('links that a theme supplies', () => {
  it('are links only when they are https, else plain text', async () => {
    const open = async (homepage: string) => {
      const neon = theme('neon', { name: 'Neon' });
      await renderSite('/?view=themes&theme=neon', { override: themesOverride({ themes: [neon], details: { neon: detail(neon, { homepage }) } }) }, WITH_THEMES);
      const dialog = await screen.findByRole('dialog');
      await within(dialog).findByText(homepage);
      return dialog;
    };
    let dialog = await open('https://example.com/neon');
    expect((within(dialog).getByText('https://example.com/neon') as HTMLAnchorElement).closest('a')?.getAttribute('href')).toBe('https://example.com/neon');
    unmountSite();
    for (const bad of ['javascript:alert(1)', 'http://example.com', 'data:text/html,x']) {
      dialog = await open(bad);
      expect(within(dialog).getByText(bad).closest('a')).toBeNull();
      unmountSite();
    }
  });
});
