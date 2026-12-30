// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { renderSite, unmountSite, WITH_THEMES } from './test/mount';
import { site } from './test/server';
import { detail, previewOf, theme, themesOverride, type ThemesFake } from './test/themesFake';

afterEach(unmountSite);

const ember = theme('ember', { name: 'Ember', version: '2.0.0' });
const harbor = theme('harbor', { name: 'Harbor' });
const appliedBody = (extra: Record<string, unknown> = {}) => ({ site: site('s1', { revision: 2, themeId: 'harbor' }), changes: { theme: true, tokens: true, chrome: true }, addedParts: [], warnings: [], unpublished: true, undo: { themeId: 'ember', tokens: {} }, ...extra });

function open(fake: Partial<ThemesFake> = {}, applied: ((body: Record<string, unknown>) => Response) | null = null, siteExtra: Record<string, unknown> = {}, path = '/s1?tab=theme') {
  const posts: Array<Record<string, unknown>> = [];
  const themes = themesOverride({ themes: [ember, harbor], details: { harbor: detail(harbor, { schemes: [{ id: 'dark', name: 'Night', primary: '#f00', background: '#000' }] }), ember: detail(ember) }, ...fake });
  return renderSite(path, {
    sites: [site('s1', { homePageId: 'p1', themeId: 'ember', themeVersion: '2.0.0', themeScheme: null, revision: 1, ...siteExtra })],
    override: (method, route, body, query) => {
      if (method === 'POST' && route === '/sites/s1/theme') {
        posts.push(body as Record<string, unknown>);
        return applied ? applied(body as Record<string, unknown>) : json(appliedBody());
      }
      return themes(method, route, body, query);
    },
  }, WITH_THEMES).then(r => ({ ...r, posts }));
}

const pickHarbor = async (dialog: HTMLElement) => {
  fireEvent.click(within(dialog).getByRole('button', { name: /Harbor/ }));
  await waitFor(() => expect((within(dialog).getByRole('button', { name: 'Apply theme' }) as HTMLButtonElement).disabled).toBe(false));
  await within(dialog).findByTitle(/with the theme Harbor/);
};

const openDialog = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Change theme' }));
  return screen.findByRole('dialog');
};

describe('the current theme of a site', () => {
  it('shows the theme in use with its version, and offers Change theme and Reset only with site:design', async () => {
    await open();
    const card = await screen.findByRole('region', { name: 'Theme' });
    await waitFor(() => expect(card.textContent).toContain('Ember'));
    expect(card.textContent).toContain('Version 2.0.0');
    expect(within(card).getByRole('button', { name: 'Change theme' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Reset to the theme' })).toBeTruthy();
  });

  it('says the built-in look for a site without a theme and has no Reset', async () => {
    await open({}, null, { themeId: 'base', themeVersion: null });
    const card = await screen.findByRole('region', { name: 'Theme' });
    expect(card.textContent).toContain('Built-in look');
    expect(within(card).queryByRole('button', { name: 'Reset to the theme' })).toBeNull();
  });

  it('says so when the theme is no longer installed', async () => {
    await open({ themes: [harbor] });
    expect(await screen.findByText(/no longer installed on the server/)).toBeTruthy();
  });
});

describe('Change theme', () => {
  it('previews the site’s own home page with the picked theme and scheme, in the server’s frame', async () => {
    const { site: server } = await open();
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: /Harbor/ }));
    await waitFor(() => expect(server.calls.some(c => c.path.endsWith('/sites/s1/preview') && (c.body as { themeId?: string }).themeId === 'harbor')).toBe(true));
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Night' }));
    await waitFor(() => expect(server.calls.some(c => c.path.endsWith('/preview') && (c.body as { scheme?: string }).scheme === 'dark')).toBe(true));
    const frame = await within(dialog).findByTitle(/home page of Site s1 with the theme Harbor/);
    expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin');
  });

  it('applies with the choices and the site revision, then offers Undo and says nothing is published', async () => {
    const { posts, site: server } = await open();
    const dialog = await openDialog();
    await pickHarbor(dialog);
    const keep = within(dialog).getAllByLabelText('Keep mine');
    fireEvent.click(keep[1]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply theme' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({ themeId: 'harbor', tokens: 'theme', chrome: 'keep', revision: 1 });
    const note = await screen.findByTestId('theme-changed');
    expect(note.textContent).toContain('The theme Harbor is applied');
    expect(note.textContent).toContain('Nothing is published');
    fireEvent.click(within(note).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]).toEqual({ restore: { themeId: 'ember', tokens: {} }, revision: 2 });
    await waitFor(() => expect(screen.getByTestId('theme-changed').textContent).toContain('The change was undone'));
    expect(server.calls.filter(c => c.method === 'POST' && c.path.endsWith('/sites/s1/theme'))).toHaveLength(2);
  });

  it('lists what the server warns about', async () => {
    await open({}, () => json(appliedBody({ warnings: ['blocks_unavailable: 2 block(s) of the earlier theme are not in "harbor"; they show a placeholder'] })));
    const dialog = await openDialog();
    await pickHarbor(dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply theme' }));
    expect((await screen.findByTestId('theme-notices')).textContent).toContain('2 block(s) of the earlier theme');
  });

  it.each([
    ['reserved_address', 400, /address this server reserves/],
    ['conflict', 409, /Someone changed this at the same moment/],
    ['theme_missing', 409, /no longer installed/],
    ['unknown_scheme', 400, /no such colour scheme/],
  ])('says in plain words what %s means and keeps the dialog open', async (code, status, text) => {
    await open({}, () => json({ error: 'x', code }, status));
    const dialog = await openDialog();
    await pickHarbor(dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply theme' }));
    expect(await within(dialog).findByText(text)).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('Reset to the theme applies the same theme with its colours and fonts and keeps the header and footer', async () => {
    const { posts } = await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Reset to the theme' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({ themeId: 'ember', tokens: 'theme', chrome: 'keep', revision: 1 });
  });
});

describe('Use on this site', () => {
  it('opens Change theme with the theme named in the address, and drops it from the address', async () => {
    const { fake, site: server } = await open({}, null, {}, '/s1?tab=theme&change=harbor');
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(server.calls.some(c => c.path.endsWith('/preview') && (c.body as { themeId?: string }).themeId === 'harbor')).toBe(true));
    expect((within(dialog).getByRole('button', { name: /Harbor/ }) as HTMLButtonElement).getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => expect(fake.state.path).not.toContain('change='));
  });

  it('the details dialog offers it for a person who may design', async () => {
    const { fake } = await renderSite('/?view=themes&theme=harbor', { override: themesOverride({ themes: [harbor] }), sites: [site('s1', { name: 'Docs', homePageId: 'p1' })] }, WITH_THEMES);
    fireEvent.click(await screen.findByRole('button', { name: 'Use on Docs' }));
    expect(fake.state.path).toBe('/s1?tab=theme&change=harbor');
  });
});

describe('the review fixes', () => {
  it('lists the site’s menus for the theme’s header and footer (the server’s suggestion first), sends the choice, and hides them for Keep mine', async () => {
    const { posts } = await open({ preview: { ...previewOf(), suggested: { headerMenuId: 'mn1', footerMenuId: null } } });
    const dialog = await openDialog();
    await pickHarbor(dialog);
    const header = within(dialog).getByLabelText('Menu in the header') as HTMLSelectElement;
    const footer = within(dialog).getByLabelText('Menu in the footer') as HTMLSelectElement;
    await waitFor(() => expect(header.value).toBe('mn1'));
    expect(footer.value).toBe('');
    fireEvent.change(footer, { target: { value: 'mn1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply theme' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ themeId: 'harbor', chrome: 'theme', headerMenuId: 'mn1', footerMenuId: 'mn1' });
  });

  it('does not offer the menus when the header and footer are kept', async () => {
    await open();
    const dialog = await openDialog();
    await pickHarbor(dialog);
    fireEvent.click(within(dialog).getAllByLabelText('Keep mine')[1]);
    expect(within(dialog).queryByLabelText('Menu in the header')).toBeNull();
  });

  it('forces the colour mode in the preview of the site', async () => {
    const { site: server } = await open();
    const dialog = await openDialog();
    await pickHarbor(dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dark' }));
    await waitFor(() => expect(server.calls.some(c => c.path.endsWith('/sites/s1/preview') && (c.body as { mode?: string }).mode === 'dark')).toBe(true));
  });

  it('writes a notice by its code in the Console’s language and falls back to the server’s sentence', async () => {
    await open({}, () => json(appliedBody({ warnings: [
      { code: 'palette_kept', params: { colours: '#2f5bea' }, message: 'server text one' },
      { code: 'blocks_unavailable', params: { count: 2 }, message: 'server text two' },
      { code: 'something_new', message: 'server text three' },
      { code: 'form_created', params: { form: 'Contact' }, message: 'server form' },
      { code: 'font_included', params: { font: 'Fraunces' }, message: 'server font' },
    ] })));
    const dialog = await openDialog();
    await pickHarbor(dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply theme' }));
    const list = await screen.findByTestId('theme-notices');
    expect(list.textContent).toContain('Some palette colours (#2f5bea) are still used by your pages');
    expect(list.textContent).toContain('server text two');
    expect(list.textContent).toContain('server text three');
    expect(list.textContent).toContain('A form “Contact” was made');
    expect(list.textContent).toContain('includes the font Fraunces');
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
  });

  it('shows what is stored after an apply: the colour form and the sample read the reloaded site', async () => {
    const ctx = await open();
    await waitFor(() => expect((screen.getAllByLabelText(/^Primary/)[0] as HTMLInputElement).value).toBe(ctx.site.state.sites[0].theme.colors.primary));
    const dialog = await openDialog();
    await pickHarbor(dialog);
    ctx.site.state.sites[0] = { ...ctx.site.state.sites[0], theme: { ...ctx.site.state.sites[0].theme, colors: { ...ctx.site.state.sites[0].theme.colors, primary: '#123456' } }, revision: 2 };
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply theme' }));
    await waitFor(() => expect((screen.getAllByLabelText(/^Primary/)[0] as HTMLInputElement).value).toBe('#123456'));
  });
});
