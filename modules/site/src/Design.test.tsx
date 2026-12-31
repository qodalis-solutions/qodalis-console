// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import type { PartKind } from './api';
import { pickRowAction, rowOf } from './test/rowMenu';
import { renderSite, unmountSite } from './test/mount';
import { page, part, site, type Options } from './test/server';

afterEach(unmountSite);

type Ctx = Awaited<ReturnType<typeof open>>;
const open = (path = '/s1?tab=design', options: Options = {}, permissions?: string[]) => renderSite(path, options, permissions);
const row = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;
const names = () => screen.queryAllByRole('row').slice(1).map(r => within(r).queryAllByRole('button')[0]?.textContent);
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const dialog = () => screen.findByRole('dialog');
/** Opens the "…" menu of a part's row. */
const menuOf = async (name: string) => {
  fireEvent.click(within(await screen.findByRole('group', { name: `Actions for ${name}` })).getByRole('button', { name: 'More actions' }));
  return screen.findByRole('menu');
};
const pick = async (name: string, action: string) => fireEvent.click(within(await menuOf(name)).getByRole('menuitem', { name: action }));
const calls = (ctx: Ctx, method: string, suffix: string) => ctx.site.calls.filter(c => c.method === method && c.path.endsWith(suffix));
const make = (id: string, kind: PartKind, name = `Part ${id}`, extra = {}) => part(id, { kind, name, ...extra });
const type = (d: HTMLElement, value: string) => fireEvent.change(within(d).getByLabelText(/^Name/), { target: { value } });

describe('Design tab: the lists', () => {
  it('has three Design items in the navigation (Header & footer, Reusable blocks, Page templates); Header & footer has the lists Header and Footer, Header first', async () => {
    await open('/s1?tab=design', { parts: [] });
    const nav = screen.getByRole('navigation', { name: 'Site sections' });
    expect(within(nav).getAllByRole('button').map(b => b.textContent)).toEqual([
      'Overview', 'Pages', 'Menus', 'Media', 'Forms', 'Texts', 'Data', 'Theme', 'Header & footer', 'Reusable blocks', 'Page templates', 'Flows', 'Versions', 'Redirects', 'General', 'Address', 'Search engines', 'Scripts', 'Plugin blocks', 'Danger zone',
    ]);
    expect(within(nav).getByRole('button', { name: 'Header & footer' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Header', 'Footer']);
    expect(screen.getByRole('tab', { name: 'Header' }).getAttribute('aria-selected')).toBe('true');
  });

  it('lists the headers of the site with the kind, the Default badge and a note that the built-in one is used otherwise', async () => {
    const ctx = await open('/s1?tab=design', {
      sites: [site('s1', { homePageId: 'p1', header: 'h1' })],
      parts: [make('h1', 'header', 'Main header'), make('h2', 'header', 'Alternative'), make('f1', 'footer', 'Main footer')],
    });
    await screen.findByText('Main header');
    expect(names()).toEqual(['Alternative', 'Main header']);
    expect(within(row('Main header')).getByText('Default')).toBeTruthy();
    expect(within(row('Alternative')).queryByText('Default')).toBeNull();
    // the tab already says the kind: no Kind column
    expect(within(row('Main header')).queryByText('Header')).toBeNull();
    expect(screen.queryByText('The site uses the built-in header (the logo and the header menu).')).toBeNull();
    expect(calls(ctx, 'GET', '/sites/s1/parts').length).toBe(0);
    expect(ctx.site.calls.some(c => c.path.includes('/sites/s1/parts?') && c.path.includes('kind=header'))).toBe(true);
    // the footer area: its own list, and no default yet
    fireEvent.click(screen.getByRole('tab', { name: 'Footer' }));
    await screen.findByText('Main footer');
    expect(names()).toEqual(['Main footer']);
    expect(ctx.fake.state.path).toContain('view=footer');
    expect(screen.getByText('The site uses the built-in footer (the footer menu and text).')).toBeTruthy();
    expect(within(row('Main footer')).queryByText('Default')).toBeNull();
  });

  it('keeps Open in the row and the other actions in the "…" menu, Delete last in the danger colour; Updated is relative with the full date in a tooltip', async () => {
    await open('/s1?tab=design', { sites: [site('s1', { homePageId: 'p1', header: 'h1' })], parts: [make('h1', 'header', 'Main header')] });
    await screen.findByText('Main header');
    const group = screen.getByRole('group', { name: 'Actions for Main header' });
    expect(within(group).getAllByRole('button').map(b => b.textContent)).toEqual(['Open', '']);
    const menu = await menuOf('Main header');
    const items = within(menu).getAllByRole('menuitem');
    expect(items.map(i => i.textContent)).toEqual(['Rename', 'Duplicate', 'Usage', 'Use built-in header', 'Delete']);
    expect(items[items.length - 1].className).toMatch(/error|danger/);
    const time = row('Main header').querySelector('time') as HTMLTimeElement;
    expect(time.getAttribute('title')).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Kind' })).toBeNull();
  });

  it('opens an area from the URL, and the kinds that are no defaults have no default actions', async () => {
    await open('/s1?tab=design&view=shared', { parts: [make('s1', 'shared', 'Promo'), make('h1', 'header', 'Head')] });
    await screen.findByText('Promo');
    expect(names()).toEqual(['Promo']);
    expect(within(row('Promo')).queryByText('Shared block')).toBeNull();
    expect(screen.queryByRole('button', { name: /Use as site/ })).toBeNull();
  });

  it('searches by name through `q` in the URL and goes back to the first page; changing the area clears the search', async () => {
    const ctx = await open('/s1?tab=design&view=snippet', { parts: [make('a', 'snippet', 'Alpha card'), make('b', 'snippet', 'Beta card'), make('c', 'template', 'Alpha page')] });
    await screen.findByText('Alpha card');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search by name' }), { target: { value: 'BETA' } });
    await waitFor(() => expect(ctx.site.calls.some(c => c.path.includes('/parts?') && c.path.includes('q=BETA'))).toBe(true));
    await waitFor(() => expect(names()).toEqual(['Beta card']));
    expect(ctx.fake.state.path).toContain('q=BETA');
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Site sections' })).getByRole('button', { name: 'Page templates' }));
    await screen.findByText('Alpha page');
    expect(ctx.fake.state.path).not.toContain('q=');
    expect(names()).toEqual(['Alpha page']);
  });

  it('says when a search finds nothing, with a way to clear it', async () => {
    await open('/s1?tab=design&q=zzz', { parts: [make('h1', 'header', 'Main')] });
    expect(await screen.findByText('Nothing matches the search')).toBeTruthy();
    fireEvent.click(button('Clear search'));
    expect(await screen.findByText('Main')).toBeTruthy();
  });

  it('pages through the parts (page and size in the URL, {items,total} from the server)', async () => {
    const parts = Array.from({ length: 25 }, (_, i) => make(`s${i}`, 'shared', `Block ${String(i).padStart(2, '0')}`));
    const ctx = await open('/s1?tab=design&view=shared', { parts });
    await screen.findByText('Block 00');
    expect(names()).toHaveLength(20);
    fireEvent.click(button('Next'));
    expect(await screen.findByText('Block 20')).toBeTruthy();
    expect(ctx.fake.state.path).toContain('page=2');
    expect(names()).toHaveLength(5);
    expect(ctx.site.calls.some(c => c.path.includes('/parts?') && c.path.includes('page=2') && c.path.includes('size=20') && c.path.includes('kind=shared'))).toBe(true);
    // a link to a page that does not exist goes to the last one
    unmountSite();
    const again = await open('/s1?tab=design&view=shared&page=9', { parts });
    await screen.findByText('Block 20');
    expect(again.fake.state.path).toContain('page=2');
  });

  it('shows an empty state per area with the action to make the first one', async () => {
    await open('/s1?tab=design&view=snippet', { parts: [] });
    expect(await screen.findByText('No saved blocks yet')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'New saved block' })).toHaveLength(2);
    unmountSite();
    await open('/s1?tab=design&view=template', { parts: [] }, ['site:read']);
    expect(await screen.findByText('No page templates yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New page template' })).toBeNull();
  });

  it('shows a failure with a retry', async () => {
    let fail = true;
    await open('/s1?tab=design', { override: (m, route) => (fail && route.endsWith('/parts') ? json({ error: 'boom', code: 'x' }, 500) : undefined) });
    expect(await screen.findByText('Could not load the list')).toBeTruthy();
    fail = false;
    fireEvent.click(button('Retry'));
    expect(await screen.findByText('No headers yet')).toBeTruthy();
  });
});

describe('Design tab: create, rename, duplicate', () => {
  it('creates a part with an empty document (Create disabled until there is a name) and opens it in the part editor', async () => {
    const ctx = await open('/s1?tab=design&view=footer', { parts: [] });
    await screen.findByText('No footers yet');
    fireEvent.click(screen.getAllByRole('button', { name: 'New footer' })[0]);
    const d = await dialog();
    const create = within(d).getByRole('button', { name: 'Create' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    type(d, '   ');
    expect(create.disabled).toBe(true);
    type(d, '  Site footer ');
    await waitFor(() => expect(create.disabled).toBe(false));
    type(d, 'x'.repeat(101));
    await waitFor(() => expect(create.disabled).toBe(true));
    type(d, '  Site footer ');
    await waitFor(() => expect(create.disabled).toBe(false));
    fireEvent.click(create);
    await waitFor(() => expect(calls(ctx, 'POST', '/sites/s1/parts')).toHaveLength(1));
    expect(calls(ctx, 'POST', '/sites/s1/parts')[0].body).toEqual({ kind: 'footer', name: 'Site footer', document: { version: 1, blocks: [] } });
    const created = ctx.site.state.parts[0];
    await waitFor(() => expect(ctx.fake.state.path).toBe(`/s1/parts/${created.id}`));
    expect(await screen.findByTestId('part-editor')).toBeTruthy();
  });

  it('shows a taken name under the field and keeps the dialog open', async () => {
    const ctx = await open('/s1?tab=design', { parts: [make('h1', 'header', 'Main header')] });
    await screen.findByText('Main header');
    fireEvent.click(screen.getAllByRole('button', { name: 'New header' })[0]);
    const d = await dialog();
    type(d, 'main HEADER');
    fireEvent.click(within(d).getByRole('button', { name: 'Create' }));
    expect(await within(d).findByText('Another part of this kind already has this name.')).toBeTruthy();
    expect((within(d).getByLabelText(/^Name/) as HTMLInputElement).getAttribute('aria-invalid')).toBe('true');
    expect(ctx.site.state.parts).toHaveLength(1);
    expect(ctx.fake.state.path).toContain('tab=design');
    // typing another name clears it and works
    type(d, 'Second header');
    await waitFor(() => expect((within(d).getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled).toBe(false));
  });

  it('renames with the revision (Rename disabled until the name changes) and shows a taken name on the field', async () => {
    const ctx = await open('/s1?tab=design&view=shared', { parts: [make('a', 'shared', 'Promo', { revision: 4 }), make('b', 'shared', 'Banner')] });
    await screen.findByText('Promo');
    await pick('Promo', 'Rename');
    const d = await dialog();
    const submit = within(d).getByRole('button', { name: 'Rename' }) as HTMLButtonElement;
    expect((within(d).getByLabelText(/^Name/) as HTMLInputElement).value).toBe('Promo');
    expect(submit.disabled).toBe(true);
    type(d, 'banner');
    fireEvent.click(submit);
    expect(await within(d).findByText('Another part of this kind already has this name.')).toBeTruthy();
    type(d, ' Offer ');
    await waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.click(submit);
    await waitFor(() => expect(calls(ctx, 'PUT', '/parts/a')).toHaveLength(2));
    // the first call was the refused name
    expect(calls(ctx, 'PUT', '/parts/a')[0].body).toEqual({ name: 'banner', revision: 4 });
    expect(calls(ctx, 'PUT', '/parts/a')[1].body).toEqual({ name: 'Offer', revision: 4 });
    expect(await screen.findByText('Offer')).toBeTruthy();
    expect(screen.queryByText('Promo')).toBeNull();
    expect(ctx.fake.state.notices).toContainEqual({ message: 'Renamed to Offer', kind: 'success' });
  });

  it('says so when the part changed under the rename (conflict) and reloads the list', async () => {
    const ctx = await open('/s1?tab=design&view=shared', { parts: [make('a', 'shared', 'Promo', { revision: 1 })] });
    await screen.findByText('Promo');
    ctx.site.state.parts[0].revision = 3;
    await pick('Promo', 'Rename');
    const d = await dialog();
    type(d, 'Offer');
    fireEvent.click(within(d).getByRole('button', { name: 'Rename' }));
    expect(await within(d).findByText(/Someone changed this at the same moment/)).toBeTruthy();
    expect(ctx.site.state.parts[0].name).toBe('Promo');
  });

  it('duplicates a part and lists the copy', async () => {
    const ctx = await open('/s1?tab=design', { parts: [make('h1', 'header', 'Main header')] });
    await screen.findByText('Main header');
    await pick('Main header', 'Duplicate');
    expect(await screen.findByText('Main header (copy)')).toBeTruthy();
    expect(calls(ctx, 'POST', '/parts/h1/duplicate')).toHaveLength(1);
    await pick('Main header', 'Duplicate');
    expect(await screen.findByText('Main header (copy 2)')).toBeTruthy();
    expect(ctx.fake.state.notices).toContainEqual({ message: 'Created Main header (copy)', kind: 'success' });
  });

  it('opens a part in the part editor route', async () => {
    const ctx = await open('/s1?tab=design', { parts: [make('t1', 'header', 'Landing')] });
    await screen.findByText('Landing');
    fireEvent.click(button('Open Landing'));
    expect(ctx.fake.state.path).toBe('/s1/parts/t1');
    expect(await screen.findByTestId('part-editor')).toBeTruthy();
    fireEvent.click(button('Back to Design'));
    // back goes to the area of the part's kind
    await waitFor(() => expect(ctx.fake.state.path).toBe('/s1?tab=design&view=header'));
    expect(await screen.findByText('Landing')).toBeTruthy();
  });

  it('opens the part editor from the name too, and from a direct link', async () => {
    const ctx = await open('/s1?tab=design', { parts: [make('h1', 'header', 'Main header')] });
    fireEvent.click(await screen.findByRole('button', { name: 'Main header' }));
    expect(ctx.fake.state.path).toBe('/s1/parts/h1');
    unmountSite();
    await open('/s1/parts/h1', { parts: [make('h1', 'header', 'Main header')] });
    expect(await screen.findByTestId('part-editor')).toBeTruthy();
  });
});

describe('Design tab: usage and delete', () => {
  const used = () => ({
    sites: [site('s1', { homePageId: 'p1', header: 'h1' })],
    pages: [page('p1', { slug: '', path: '/', title: 'Home', header: 'h1' }), page('p2', { path: '/about', title: 'About', document: { version: 1 as const, blocks: [{ id: 'b', type: 'shared', settings: { part: 'sh' } }] } })],
    parts: [make('h1', 'header', 'Main header'), make('sh', 'shared', 'Promo'), make('w', 'shared', 'Wrapper', { document: { version: 1, blocks: [{ id: 'b', type: 'shared', settings: { part: 'sh' } }] } }), make('free', 'snippet', 'Free')],
  });

  it('shows where a part is used, with links to the page editor, the part editor and Settings', async () => {
    const ctx = await open('/s1?tab=design&view=shared', used());
    await screen.findByText('Promo');
    await pick('Promo', 'Usage');
    const d = await dialog();
    expect(within(d).getByText('Where Promo is used')).toBeTruthy();
    expect(within(d).getByText(/as shared block/)).toBeTruthy();
    fireEvent.click(within(d).getByRole('button', { name: 'About' }));
    expect(ctx.fake.state.path).toBe('/s1/pages/p2');
    unmountSite();
    const second = await open('/s1?tab=design&view=shared', used());
    await screen.findByText('Promo');
    await pick('Promo', 'Usage');
    fireEvent.click(within(await dialog()).getByRole('button', { name: 'Wrapper' }));
    expect(second.fake.state.path).toBe('/s1/parts/w');
    unmountSite();
    const third = await open('/s1?tab=design', used());
    await screen.findByText('Main header');
    await pick('Main header', 'Usage');
    const field = await dialog();
    expect(within(field).getByText(/as header/)).toBeTruthy();
    fireEvent.click(within(field).getByRole('button', { name: "The site's default header (Settings)" }));
    expect(third.fake.state.path).toBe('/s1?tab=settings');
  });

  it('says when a part is used nowhere', async () => {
    await open('/s1?tab=design&view=snippet', used());
    await screen.findByText('Free');
    await pick('Free', 'Usage');
    expect(await within(await dialog()).findByText('It is not used anywhere.')).toBeTruthy();
  });

  it('deletes a part that is not used after a confirmation', async () => {
    const ctx = await open('/s1?tab=design&view=snippet', used());
    await screen.findByText('Free');
    await pick('Free', 'Delete');
    fireEvent.click(within(await dialog()).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(ctx.site.state.parts.some(p => p.id === 'free')).toBe(false));
    expect(await screen.findByText('No saved blocks yet')).toBeTruthy();
  });

  it('refuses to delete a part in use (409 in_use) and lists where it is used with links; it stays', async () => {
    const ctx = await open('/s1?tab=design&view=shared', used());
    await screen.findByText('Promo');
    await pick('Promo', 'Delete');
    fireEvent.click(within(await dialog()).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Promo is in use')).toBeTruthy();
    const d = screen.getByRole('dialog', { name: 'Promo is in use' });
    expect(within(d).getByText(/cannot be deleted while it is used/)).toBeTruthy();
    expect(within(d).getByRole('button', { name: 'About' })).toBeTruthy();
    expect(within(d).getByRole('button', { name: 'Wrapper' })).toBeTruthy();
    expect(ctx.site.state.parts.some(p => p.id === 'sh')).toBe(true);
    fireEvent.click(within(d).getByRole('button', { name: 'About' }));
    expect(ctx.fake.state.path).toBe('/s1/pages/p2');
    expect(ctx.site.state.parts.some(p => p.id === 'sh')).toBe(true);
  });

  it('names the Settings tab for a part that is the default header of the site', async () => {
    const ctx = await open('/s1?tab=design', used());
    await screen.findByText('Main header');
    await pick('Main header', 'Delete');
    fireEvent.click(within(await dialog()).getByRole('button', { name: 'Delete' }));
    const d = await screen.findByRole('dialog', { name: 'Main header is in use' });
    fireEvent.click(within(d).getByRole('button', { name: "The site's default header (Settings)" }));
    expect(ctx.fake.state.path).toBe('/s1?tab=settings');
  });
});

describe('Design tab: the site default header and footer', () => {
  it('uses a header as the site header (site:design, with the revision) and moves the Default badge', async () => {
    const ctx = await open('/s1?tab=design', { sites: [site('s1', { homePageId: 'p1', header: 'h1', revision: 3 })], parts: [make('h1', 'header', 'Main'), make('h2', 'header', 'Alternative')] });
    await screen.findByText('Alternative');
    expect(within(row('Main')).getByText('Default')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Use as site header (Main)' })).toBeNull();
    await pick('Alternative', 'Use as site header');
    await waitFor(() => expect(calls(ctx, 'PUT', '/sites/s1')).toHaveLength(1));
    expect(calls(ctx, 'PUT', '/sites/s1')[0].body).toEqual({ header: 'h2', revision: 3 });
    await waitFor(() => expect(within(row('Alternative')).queryByText('Default')).toBeTruthy());
    expect(within(row('Main')).queryByText('Default')).toBeNull();
    expect(ctx.fake.state.notices).toContainEqual({ message: 'Alternative is now the site header', kind: 'success' });
  });

  it('goes back to the built-in footer with "Use built-in footer"', async () => {
    const ctx = await open('/s1?tab=design&view=footer', { sites: [site('s1', { homePageId: 'p1', footer: 'f1' })], parts: [make('f1', 'footer', 'Main footer')] });
    await screen.findByText('Main footer');
    await pick('Main footer', 'Use built-in footer');
    await waitFor(() => expect(calls(ctx, 'PUT', '/sites/s1')).toHaveLength(1));
    expect(calls(ctx, 'PUT', '/sites/s1')[0].body).toEqual({ footer: null, revision: 1 });
    await waitFor(() => expect(within(row('Main footer')).queryByText('Default')).toBeNull());
    expect(await screen.findByText('The site uses the built-in footer (the footer menu and text).')).toBeTruthy();
  });

  it('shows a refusal of the site update as a notice', async () => {
    const ctx = await open('/s1?tab=design', { parts: [make('h1', 'header', 'Main')], override: (m, route) => (m === 'PUT' && route === '/sites/s1' ? json({ error: 'x', code: 'conflict', field: 'revision' }, 409) : undefined) });
    await screen.findByText('Main');
    await pick('Main', 'Use as site header');
    await waitFor(() => expect(ctx.fake.state.notices.some(n => n.kind === 'error' && n.message.includes('Someone changed this'))).toBe(true));
  });
});

describe('Design tab: permissions', () => {
  const parts = () => [make('h1', 'header', 'Main header'), make('s1', 'shared', 'Promo')];

  it('gives a read-only viewer no write action: Open and Usage only', async () => {
    await open('/s1?tab=design', { parts: parts() }, ['site:read']);
    await screen.findByText('Main header');
    expect(screen.queryByRole('button', { name: 'New header' })).toBeNull();
    for (const action of ['Rename', 'Duplicate', 'Delete', 'Use as site header']) expect(screen.queryByRole('button', { name: new RegExp(`^${action}`) })).toBeNull();
    expect(button('Open Main header')).toBeTruthy();
    const menu = await menuOf('Main header');
    expect(within(menu).getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Usage']);
    expect((within(menu).getByRole('menuitem', { name: 'Usage' }) as HTMLButtonElement).getAttribute('aria-disabled')).not.toBe('true');
  });

  it('keeps header and footer actions disabled, with the reason, without site:design; the other kinds work', async () => {
    const ctx = await open('/s1?tab=design', { parts: parts() }, ['site:read', 'site:edit']);
    await screen.findByText('Main header');
    const reason = 'Needs the design permission (site:design).';
    expect(button('New header').disabled).toBe(true);
    expect(button('New header').getAttribute('title')).toBe(reason);
    const menu = await menuOf('Main header');
    for (const name of ['Rename', 'Duplicate', 'Delete', 'Use as site header']) {
      const entry = within(menu).getByRole('menuitem', { name }) as HTMLButtonElement;
      expect(entry.disabled || entry.getAttribute('aria-disabled') === 'true', name).toBe(true);
      expect(entry.getAttribute('title'), name).toBe(reason);
    }
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(button('Open Main header').disabled).toBe(false);
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Site sections' })).getByRole('button', { name: 'Reusable blocks' }));
    await screen.findByText('Promo');
    expect(button('New shared block').disabled).toBe(false);
    const promoMenu = await menuOf('Promo');
    for (const name of ['Rename', 'Duplicate', 'Delete']) {
      const entry = within(promoMenu).getByRole('menuitem', { name }) as HTMLButtonElement;
      expect(entry.disabled || entry.getAttribute('aria-disabled') === 'true', name).toBe(false);
    }
    fireEvent.click(within(promoMenu).getByRole('menuitem', { name: 'Duplicate' }));
    await waitFor(() => expect(ctx.site.state.parts.some(p => p.name === 'Promo (copy)')).toBe(true));
  });

  it('with site:edit and site:design everything is enabled; site:design alone is read-only', async () => {
    await open('/s1?tab=design', { parts: parts() });
    await screen.findByText('Main header');
    expect(button('New header').disabled).toBe(false);
    const own = await menuOf('Main header');
    const useAs = within(own).getByRole('menuitem', { name: 'Use as site header' }) as HTMLButtonElement;
    expect(useAs.disabled || useAs.getAttribute('aria-disabled') === 'true').toBe(false);
    unmountSite();
    await open('/s1?tab=design', { parts: parts() }, ['site:read', 'site:design']);
    await screen.findByText('Main header');
    expect(screen.queryByRole('button', { name: 'New header' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /^Use as site header/ })).toBeNull();
  });
});

describe('permission refusals read clearly', () => {
  it('shows a 403 of a menu of the header as the permission text', async () => {
    const ctx = await open('/s1?tab=menus', { sites: [site('s1', { homePageId: 'p1', headerMenuId: 'mn1' })] }, ['site:read', 'site:edit']);
    await screen.findByText('Menu mn1');
    await pickRowAction(rowOf('Menu mn1'), 'Delete');
    fireEvent.click(within(await dialog()).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(ctx.fake.state.notices.some(n => n.kind === 'error' && n.message.includes('site:design'))).toBe(true));
    expect(ctx.site.state.menus).toHaveLength(1);
  });
});
