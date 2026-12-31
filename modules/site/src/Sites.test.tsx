// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { renderSite, unmountSite } from './test/mount';
import { page, site } from './test/server';

afterEach(unmountSite);

const posts = (s: Awaited<ReturnType<typeof renderSite>>['site'], suffix: string, method = 'POST') => s.calls.filter(c => c.method === method && c.path.endsWith(suffix));
const field = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;
const manySites = (n: number) => Array.from({ length: n }, (_, i) => site(`s${i + 1}`, { name: `Site ${i + 1}` }));

describe('sites list', () => {
  it('shows a card per site: name, state, address as a link, pages, last publish and language; the card opens the site', async () => {
    const { fake } = await renderSite('/', {
      sites: [
        site('s1', { name: 'Docs', pathPrefix: '/docs', url: '/docs', hosts: ['docs.example.com'], activeVersionId: 'v2', pageCount: 3, language: 'de' }),
        site('s2', { name: 'Root site', pageCount: 1 }),
      ],
    });
    const docs = await screen.findByRole('button', { name: 'Open Docs' });
    const card = docs.closest('li') as HTMLElement;
    expect(card.textContent).toContain('Live');
    expect(card.textContent).toContain('3 pages');
    expect(card.textContent).toContain('German');
    expect(card.textContent).toContain('·');
    await waitFor(() => expect(card.textContent).toMatch(/Last published/));
    const link = within(card).getByRole('link', { name: /Open http:\/\/docs\.example\.com:3000\/docs in a new tab/ }) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('http://docs.example.com:3000/docs');
    expect(within(card).getByTestId('address-guessed').textContent).toBe('Guessed from this Console’s address. Set the public address.');
    expect(link.target).toBe('_blank');
    expect(link.rel).toContain('noopener');
    const root = (await screen.findByRole('button', { name: 'Open Root site' })).closest('li') as HTMLElement;
    expect(root.textContent).toContain('Never published');
    expect(root.textContent).toContain('1 page');
    expect((within(root).getByRole('button', { name: 'Visit site' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(card).getByRole('button', { name: 'Manage' }));
    expect(fake.state.path).toBe('/s1');
  });

  it('says Unpublished changes for a live site with changed pages', async () => {
    await renderSite('/', { sites: [site('s1', { name: 'Docs', activeVersionId: 'v2', homePageId: 'p1' })], pages: [page('p1', { siteId: 's1', state: 'changed', slug: '', path: '/' })] });
    const card = (await screen.findByRole('button', { name: 'Open Docs' })).closest('li') as HTMLElement;
    await waitFor(() => expect(card.textContent).toContain('Unpublished changes'));
  });

  it('has Settings and Delete… in the ⋯ menu; Delete keeps its confirmation', async () => {
    const { fake, site: server } = await renderSite('/', { sites: [site('s1', { name: 'Docs' })] });
    const card = (await screen.findByRole('button', { name: 'Open Docs' })).closest('li') as HTMLElement;
    expect(within(card).queryByRole('button', { name: /^Delete/ })).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: 'More actions for Docs' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Settings' }));
    expect(fake.state.path).toBe('/s1?tab=settings');
    fake.context.navigate('/');
    const again = (await screen.findByRole('button', { name: 'Open Docs' })).closest('li') as HTMLElement;
    fireEvent.click(within(again).getByRole('button', { name: 'More actions for Docs' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete…' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/all its pages, versions, uploaded files, forms and submissions/)).toBeTruthy();
    const submit = within(dialog).getByRole('button', { name: 'Delete site' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    const input = within(dialog).getByLabelText('Type the site name to confirm');
    fireEvent.change(input, { target: { value: 'docs' } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(input, { target: { value: 'Docs' } });
    await waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.click(submit);
    await waitFor(() => expect(posts(server, '/sites/s1', 'DELETE')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Open Docs' })).toBeNull());
  });

  it('only offers Settings to a viewer without site:admin', async () => {
    await renderSite('/', {}, ['site:read']);
    const card = (await screen.findByRole('button', { name: 'Open Site s1' })).closest('li') as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: 'More actions for Site s1' }));
    expect(await screen.findByRole('menuitem', { name: 'Settings' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Delete…' })).toBeNull();
  });

  it('is paged by the server and keeps the page in the URL', async () => {
    const { site: server } = await renderSite('/', { sites: manySites(25) });
    await screen.findByRole('button', { name: 'Open Site 1' });
    expect(screen.queryByRole('button', { name: 'Open Site 21' })).toBeNull();
    expect(server.calls.some(c => c.path.includes('/sites?') && c.path.includes('page=1'))).toBe(true);
    unmountSite();
    const second = await renderSite('/?page=2', { sites: manySites(25) });
    expect(await screen.findByRole('button', { name: 'Open Site 21' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open Site 1' })).toBeNull();
    expect(second.site.calls.some(c => c.path.includes('page=2'))).toBe(true);
  });

  it('searches through q in the URL (the server filters) and says when nothing matches', async () => {
    const others = ['s3', 's4', 's5', 's6', 's7'].map(id => site(id, { name: `Other ${id}` }));
    const { fake, site: server } = await renderSite('/', { sites: [site('s1', { name: 'Docs' }), site('s2', { name: 'Shop' }), ...others] });
    await screen.findByRole('button', { name: 'Open Docs' });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search sites' }), { target: { value: 'sho' } });
    await waitFor(() => expect(fake.state.path).toContain('q=sho'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Open Docs' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Open Shop' })).toBeTruthy();
    expect(server.calls.some(c => c.path.includes('q=sho'))).toBe(true);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search sites' }), { target: { value: 'zzz' } });
    expect(await screen.findByText('No site matches "zzz"')).toBeTruthy();
  });

  it('has no search box for a few sites, a "Sites" title and a dashed New site card as the last cell', async () => {
    const { fake } = await renderSite('/', { sites: [site('s1', { name: 'Docs' }), site('s2', { name: 'Shop' })] });
    await screen.findByRole('button', { name: 'Open Docs' });
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Sites' })).toBeTruthy();
    const cells = within(screen.getByRole('list', { name: 'Sites' })).getAllByRole('listitem');
    expect(cells).toHaveLength(3);
    fireEvent.click(within(cells[2]).getByRole('button', { name: 'New site' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(fake.state.path).toBe('/');
  });

  it('shows an explanation and New site when there are no sites', async () => {
    await renderSite('/', { sites: [] });
    expect(await screen.findByText('No sites yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New site' })).toBeTruthy();
  });

  it('tells a reader without site:admin to ask an administrator', async () => {
    await renderSite('/', { sites: [] }, ['site:read']);
    expect(await screen.findByText(/Ask an administrator/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New site' })).toBeNull();
  });

  it('shows a load failure with Retry', async () => {
    let fail = true;
    await renderSite('/', { override: (method, route) => (fail && method === 'GET' && route === '/sites' ? json({ error: 'boom' }, 500) : undefined) });
    expect(await screen.findByText('Could not load the sites')).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }));
    expect(await screen.findByRole('button', { name: 'Open Site s1' })).toBeTruthy();
  });

  it('hides New site from a viewer with site:read only', async () => {
    await renderSite('/', {}, ['site:read']);
    await screen.findByRole('button', { name: 'Open Site s1' });
    expect(screen.queryByRole('button', { name: 'New site' })).toBeNull();
  });
});

const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }));
const openDialog = async (options: Parameters<typeof renderSite>[1] = {}) => {
  const ctx = await renderSite('/', options);
  await screen.findByRole('button', { name: 'Open Site s1' });
  fireEvent.click(screen.getAllByRole('button', { name: 'New site' })[0]);
  await screen.findByRole('dialog');
  return ctx;
};
const nextEnabled = () => !(screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled;

describe('new site', () => {
  it('goes through name, address, starter and summary, then creates the site with its starter and opens the Overview', async () => {
    const { site: server, fake } = await openDialog();
    expect(nextEnabled()).toBe(false);
    fireEvent.change(field(/^Name/), { target: { value: '  Help centre ' } });
    await waitFor(() => expect(nextEnabled()).toBe(true));
    next();
    // The path is proposed from the name
    const path = (await screen.findByLabelText('Path')) as HTMLInputElement;
    expect(path.value).toBe('help-centre');
    await waitFor(() => expect(screen.getByText(/^http:\/\/localhost:3000\/help-centre$/)).toBeTruthy(), { timeout: 2000 });
    await waitFor(() => expect(nextEnabled()).toBe(true), { timeout: 2000 });
    next();
    expect(await screen.findByText('Landing page')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /Business/ }));
    next();
    expect(screen.getByLabelText('Summary').textContent).toContain('Help centre');
    expect(screen.getByLabelText('Summary').textContent).toContain('Business');
    fireEvent.click(screen.getByRole('button', { name: 'Create site' }));
    await waitFor(() => expect(posts(server, '/sites')).toHaveLength(1));
    expect(posts(server, '/sites')[0].body).toEqual({ name: 'Help centre', pathPrefix: '/help-centre', hosts: [], language: 'en' });
    await waitFor(() => expect(fake.state.path).toMatch(/^\/s\d+$/), { timeout: 3000 });
    // The starter made its pages, a menu and the header and footer parts
    expect(posts(server, '/pages').map(c => c.body.title)).toEqual(['Services', 'About', 'Contact']);
    expect(posts(server, '/menus')).toHaveLength(1);
    expect(posts(server, '/parts').map(c => c.body.kind)).toEqual(['header', 'footer']);
    const update = server.calls.filter(c => c.method === 'PUT' && /\/sites\/s\d+$/.test(c.path));
    expect(update.at(-1)?.body).toMatchObject({ header: expect.any(String), footer: expect.any(String) });
    expect(fake.state.notices.some(n => n.kind === 'success')).toBe(true);
  });

  it('a blank site makes nothing besides the site', async () => {
    const { site: server } = await openDialog({ sites: [site('s1', { name: 'Site s1', pathPrefix: '/x' })] });
    fireEvent.change(field(/^Name/), { target: { value: 'Empty' } });
    await waitFor(() => expect(nextEnabled()).toBe(true));
    next();
    await screen.findByLabelText('Path');
    fireEvent.click(screen.getByRole('radio', { name: 'At the root of this server' }));
    await waitFor(() => expect(nextEnabled()).toBe(true), { timeout: 2000 });
    next();
    fireEvent.click(await screen.findByRole('radio', { name: /Blank/ }));
    next();
    fireEvent.click(screen.getByRole('button', { name: 'Create site' }));
    await waitFor(() => expect(posts(server, '/sites')).toHaveLength(1));
    expect(posts(server, '/sites')[0].body).toMatchObject({ pathPrefix: '', hosts: [] });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 });
    expect(posts(server, '/pages')).toHaveLength(0);
    expect(posts(server, '/parts')).toHaveLength(0);
  });

  it('keeps Next disabled for a bad path and shows what is wrong, also what the server refuses (a reserved or taken address)', async () => {
    await openDialog({ sites: [site('s1', { name: 'Site s1', pathPrefix: '/docs' })] });
    fireEvent.change(field(/^Name/), { target: { value: 'X' } });
    await waitFor(() => expect(nextEnabled()).toBe(true));
    next();
    const path = (await screen.findByLabelText('Path')) as HTMLInputElement;
    fireEvent.change(path, { target: { value: 'Bad Path' } });
    expect((await screen.findAllByText(/1 to 3 segments/)).length).toBeGreaterThan(0);
    expect(nextEnabled()).toBe(false);
    fireEvent.change(path, { target: { value: 'qd' } });
    expect(await screen.findByText(/cannot be api, ws or qd/, undefined, { timeout: 2000 })).toBeTruthy();
    expect(nextEnabled()).toBe(false);
    fireEvent.change(path, { target: { value: 'docs' } });
    expect(await screen.findByText('Another site already uses this address: Site s1.', undefined, { timeout: 2000 })).toBeTruthy();
    expect(nextEnabled()).toBe(false);
    fireEvent.change(path, { target: { value: 'fresh' } });
    await waitFor(() => expect(nextEnabled()).toBe(true), { timeout: 2000 });
  });

  it('says what was created when the starter fails halfway, and opens the site', async () => {
    const { fake } = await openDialog({ override: (method, route) => (method === 'POST' && route.endsWith('/menus') ? json({ error: 'menus are down' }, 500) : undefined) });
    fireEvent.change(field(/^Name/), { target: { value: 'Half' } });
    await waitFor(() => expect(nextEnabled()).toBe(true));
    next();
    await screen.findByLabelText('Path');
    await waitFor(() => expect(nextEnabled()).toBe(true), { timeout: 2000 });
    next();
    fireEvent.click(await screen.findByRole('radio', { name: /Business/ }));
    next();
    fireEvent.click(screen.getByRole('button', { name: 'Create site' }));
    const dialog = await screen.findByRole('dialog', { name: /was created, but not all of it/ }, { timeout: 3000 });
    expect(dialog.textContent).toContain('the main menu');
    expect(dialog.textContent).toContain('the page /services');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open the site' }));
    await waitFor(() => expect(fake.state.path).toMatch(/^\/s\d+$/));
  });

  it('shows a refusal of the site itself and stays on the summary', async () => {
    await openDialog({ override: (method, route) => (method === 'POST' && route === '/sites' ? json({ error: 'No more sites', code: 'invalid' }, 400) : undefined) });
    fireEvent.change(field(/^Name/), { target: { value: 'Nope' } });
    await waitFor(() => expect(nextEnabled()).toBe(true));
    next();
    await screen.findByLabelText('Path');
    await waitFor(() => expect(nextEnabled()).toBe(true), { timeout: 2000 });
    next();
    next();
    fireEvent.click(screen.getByRole('button', { name: 'Create site' }));
    expect(await screen.findByText(/No more sites/)).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
