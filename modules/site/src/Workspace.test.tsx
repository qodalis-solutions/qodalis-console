// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderSite, unmountSite } from './test/mount';
import { form, media, page, site, version } from './test/server';

afterEach(unmountSite);

const nav = () => screen.getByRole('navigation', { name: 'Site sections' });
const home = (extra = {}) => page('s1-home', { siteId: 's1', slug: '', path: '/', title: 'Home', ...extra });

describe('the site header', () => {
  it('has a breadcrumb, the name, the state, the address with a copy button, and Visit and Publish', async () => {
    const { fake } = await renderSite('/s1', { sites: [site('s1', { name: 'Docs', pathPrefix: '/docs', activeVersionId: 'v2' })], pages: [home()], versions: [version('v2', 2, { active: true })] });
    const crumbs = await screen.findByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByText('Docs').getAttribute('aria-current')).toBe('page');
    fireEvent.click(within(crumbs).getByRole('button', { name: 'Sites' }));
    expect(fake.state.path).toBe('/');
  });

  it('shows the public address as a link to the live site and Visit site opens it in a new tab', async () => {
    await renderSite('/s1', { sites: [site('s1', { name: 'Docs', pathPrefix: '/docs', activeVersionId: 'v2' })], pages: [home()] });
    const link = (await screen.findByRole('link', { name: /Open http:\/\/localhost:3000\/docs in a new tab/ })) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('http://localhost:3000/docs');
    expect(link.target).toBe('_blank');
    const visit = screen.getByRole('link', { name: 'Visit site' }) as HTMLAnchorElement;
    expect(visit.getAttribute('href')).toBe('http://localhost:3000/docs');
    expect(visit.rel).toContain('noopener');
    expect(screen.getByRole('button', { name: 'Copy address' })).toBeTruthy();
    expect(link.textContent).toBe('http://localhost:3000/docs');
  });

  it('says Never published, disables Visit, and has no dot on Publish', async () => {
    await renderSite('/s1', { pages: [home()] });
    await screen.findByRole('navigation', { name: 'Breadcrumb' });
    expect(screen.getAllByText('Never published').length).toBeGreaterThan(0);
    expect((screen.getByRole('button', { name: 'Visit site' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('img', { name: 'There are unpublished changes' })).toBeNull();
  });

  it('counts the pages with unpublished changes: a dot on Publish and a line in the header; Publish opens the dialog', async () => {
    await renderSite('/s1', {
      sites: [site('s1', { activeVersionId: 'v2' })],
      pages: [home({ state: 'published' }), page('p2', { siteId: 's1', state: 'changed' }), page('p3', { siteId: 's1', state: 'changed' }), page('p4', { siteId: 's1', state: 'draft' })],
    });
    expect(await screen.findByText('2 pages with unpublished changes')).toBeTruthy();
    expect(screen.getAllByText('Unpublished changes').length).toBeGreaterThan(0);
    await screen.findByRole('navigation', { name: 'Breadcrumb' });
    const publish = screen.getAllByRole('button', { name: /^Publish…/ })[0];
    expect(within(publish).getByRole('img', { name: 'There are unpublished changes' })).toBeTruthy();
    await waitFor(() => expect((publish as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(publish);
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('disables Publish with the reason without site:publish', async () => {
    await renderSite('/s1', { pages: [home()] }, ['site:read', 'site:edit']);
    await screen.findByRole('navigation', { name: 'Breadcrumb' });
    const publish = screen.getAllByRole('button', { name: /^Publish…/ })[0] as HTMLButtonElement;
    expect(publish.disabled).toBe(true);
    expect(publish.title).toMatch(/permission to publish/);
  });
});

describe('the grouped navigation', () => {
  it('is a nav with the groups, the Overview current by default, and every item with its own address', async () => {
    const { fake } = await renderSite('/s1', { pages: [home()] });
    await screen.findByRole('navigation', { name: 'Breadcrumb' });
    expect(within(nav()).getByRole('button', { name: 'Overview' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav()).getAllByRole('heading').map(h => h.textContent)).toEqual(['Content', 'Design', 'Automation', 'Publishing', 'Settings']);
    const open: Array<[string, string]> = [
      ['Pages', '/s1?tab=pages'], ['Menus', '/s1?tab=menus'], ['Media', '/s1?tab=media'], ['Forms', '/s1?tab=forms'], ['Data', '/s1?tab=data'], ['Theme', '/s1?tab=theme'],
      ['Header & footer', '/s1?tab=design&view=header'], ['Reusable blocks', '/s1?tab=design&view=shared'], ['Page templates', '/s1?tab=design&view=template'], ['Flows', '/s1?tab=flows'],
      ['Versions', '/s1?tab=versions'], ['Redirects', '/s1?tab=redirects'], ['General', '/s1?tab=settings'], ['Address', '/s1?tab=settings&section=address'],
      ['Search engines', '/s1?tab=settings&section=search'], ['Danger zone', '/s1?tab=settings&section=danger'], ['Overview', '/s1'],
    ];
    for (const [name, path] of open) {
      fireEvent.click(within(nav()).getByRole('button', { name }));
      await waitFor(() => expect(fake.state.path).toBe(path));
      await waitFor(() => expect(within(nav()).getByRole('button', { name }).getAttribute('aria-current')).toBe('page'));
    }
  });

  it('opens an item from its address (deep link), also the old tab addresses', async () => {
    await renderSite('/s1?tab=settings&section=address', { pages: [home()] });
    expect(await screen.findByRole('region', { name: 'Address' })).toBeTruthy();
    expect(within(nav()).getByRole('button', { name: 'Address' }).getAttribute('aria-current')).toBe('page');
    unmountSite();
    await renderSite('/s1?tab=design&view=snippet', { pages: [home()] });
    await waitFor(() => expect(within(nav()).getByRole('button', { name: 'Reusable blocks' }).getAttribute('aria-current')).toBe('page'));
    expect((await screen.findByRole('tab', { name: 'Saved blocks' })).getAttribute('aria-selected')).toBe('true');
  });

  it('leaves out Forms and Danger zone for a viewer without the permissions, and says why Theme is read-only', async () => {
    await renderSite('/s1', { pages: [home()] }, ['site:read']);
    await screen.findByRole('navigation', { name: 'Breadcrumb' });
    expect(within(nav()).queryByRole('button', { name: 'Forms' })).toBeNull();
    expect(within(nav()).queryByRole('button', { name: 'Danger zone' })).toBeNull();
    expect(within(nav()).getByRole('button', { name: 'Theme' }).getAttribute('title')).toMatch(/permission to design/);
    expect(within(nav()).getByRole('button', { name: 'Address' }).getAttribute('title')).toMatch(/permission to administer/);
  });
});

describe('the Overview', () => {
  const live = { sites: [site('s1', { name: 'Docs', pathPrefix: '/docs', hosts: ['docs.example.com'], activeVersionId: 'v2', description: 'Docs' })] };

  it('says Live, when it was last published and by whom, and leads to the versions', async () => {
    const { fake } = await renderSite('/s1', { ...live, pages: [home({ state: 'published' })], versions: [version('v2', 2, { active: true, createdBy: 'alice' })] });
    const status = await screen.findByRole('region', { name: 'Status' });
    await waitFor(() => expect(status.textContent).toMatch(/Published .* by alice · Version 2/));
    expect(within(status).getByRole('heading', { name: 'Live' })).toBeTruthy();
    expect(within(status).queryByRole('link')).toBeNull();
    fireEvent.click(within(status).getByRole('button', { name: 'See versions' }));
    expect(fake.state.path).toBe('/s1?tab=versions');
  });

  it('says when the site was never published', async () => {
    await renderSite('/s1', { pages: [home()], versions: [] });
    const status = await screen.findByRole('region', { name: 'Status' });
    await waitFor(() => expect(status.textContent).toContain('Visitors see nothing'));
    expect(status.textContent).toContain('Not published yet');
  });

  it('lists the pages with unpublished changes, each opening its editor, with a Publish button', async () => {
    const { fake } = await renderSite('/s1', { ...live, pages: [home({ state: 'published' }), page('p2', { siteId: 's1', state: 'changed', title: 'Pricing', path: '/pricing' })] });
    const list = await screen.findByRole('list', { name: 'Pages with unpublished changes' });
    expect(screen.getByText('1 page has unpublished changes:')).toBeTruthy();
    fireEvent.click(within(list).getByRole('button', { name: 'Pricing' }));
    expect(fake.state.path).toBe('/s1/pages/p2');
  });

  it('shows the next steps from the real state, ticks them, and each leads to where it is done', async () => {
    const { fake } = await renderSite('/s1', { sites: [site('s1', { name: 'Docs' })], pages: [home({ document: { version: 1, blocks: [] } })] });
    const steps = await screen.findByRole('region', { name: 'Next steps' });
    expect(within(steps).getByText(/0 of 5 done/)).toBeTruthy();
    expect(within(steps).getByRole('progressbar', { name: 'Setup progress' }).getAttribute('aria-valuenow')).toBe('0');
    expect(within(steps).getAllByRole('listitem').map(li => li.textContent?.slice(0, 12))).toEqual(['Add content ', 'Set a logo a', 'Write a desc', 'Choose where', 'Publish the ']);
    expect(within(steps).getByText('Visitors land here first, so give it a heading and a few blocks.')).toBeTruthy();
    fireEvent.click(within(steps).getByRole('button', { name: 'Add content' }));
    expect(fake.state.path).toBe('/s1/pages/s1-home');
    fake.context.navigate('/s1');
    fireEvent.click(await screen.findByRole('button', { name: 'Set a logo and a favicon' }));
    expect(fake.state.path).toBe('/s1?tab=settings');
    fake.context.navigate('/s1');
    fireEvent.click(await screen.findByRole('button', { name: 'Choose where the site is served' }));
    expect(fake.state.path).toBe('/s1?tab=settings&section=address');
  });

  it('hides the next steps per site and brings them back', async () => {
    localStorage.clear();
    await renderSite('/s1', { sites: [site('s1', { name: 'Docs' })], pages: [home({ document: { version: 1, blocks: [] } })] });
    fireEvent.click(await screen.findByRole('button', { name: 'Hide' }));
    expect(screen.queryByRole('region', { name: 'Next steps' })).toBeNull();
    expect(localStorage.getItem('qd.site.s1.nextStepsHidden')).toBe('1');
    unmountSite();
    await renderSite('/s1', { sites: [site('s1', { name: 'Docs' })], pages: [home({ document: { version: 1, blocks: [] } })] });
    fireEvent.click(await screen.findByRole('button', { name: 'Show the next steps' }));
    expect(await screen.findByRole('region', { name: 'Next steps' })).toBeTruthy();
    expect(localStorage.getItem('qd.site.s1.nextStepsHidden')).toBeNull();
  });

  it('ticks off what is done and hides the list when everything is', async () => {
    await renderSite('/s1', { sites: [site('s1', { name: 'Docs', logoMediaId: 'm1', faviconMediaId: 'm2', description: 'Docs', pathPrefix: '/docs', activeVersionId: 'v2' })], pages: [home({ state: 'published' })], media: [media('m1'), media('m2')] });
    await screen.findByRole('region', { name: 'Status' });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Next steps' })).toBeNull());
    unmountSite();
    await renderSite('/s1', { sites: [site('s1', { name: 'Docs', logoMediaId: 'm1', faviconMediaId: 'm2', description: 'Docs' })], pages: [home()] });
    const steps = await screen.findByRole('region', { name: 'Next steps' });
    expect(within(steps).getByText('Set a logo and a favicon').textContent).toContain('(done)');
    expect(within(steps).getByText('Set a logo and a favicon').className).not.toContain('line-through');
    expect(within(steps).getByRole('button', { name: 'Publish the site' })).toBeTruthy();
  });

  it('has the quick actions: add a page, edit the home page, the header and the footer, change the theme', async () => {
    const { fake } = await renderSite('/s1', { sites: [site('s1', { header: 'h1' })], pages: [home()], parts: [{ id: 'h1', siteId: 's1', kind: 'header', name: 'Main', document: { version: 1, blocks: [] }, revision: 1, createdAt: '', updatedAt: '', createdBy: null, updatedBy: null }] });
    const actions = await screen.findByRole('region', { name: 'Quick actions' });
    fireEvent.click(within(actions).getByRole('button', { name: 'Edit home page' }));
    expect(fake.state.path).toBe('/s1/pages/s1-home');
    fake.context.navigate('/s1');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit header' }));
    expect(fake.state.path).toMatch(/^\/s1\/parts\/h1/);
    fake.context.navigate('/s1');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit footer' }));
    expect(fake.state.path).toBe('/s1?tab=design&view=footer');
    fake.context.navigate('/s1');
    fireEvent.click(await screen.findByRole('button', { name: 'Change theme' }));
    expect(fake.state.path).toBe('/s1?tab=theme');
    fake.context.navigate('/s1');
    fireEvent.click(await screen.findByRole('button', { name: 'Add page' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    await waitFor(() => expect(fake.state.path).toBe('/s1?tab=pages'));
  });

  it('shows the numbers the API gives: pages (published), files, forms and new submissions', async () => {
    await renderSite('/s1', { ...live, pages: [home({ state: 'published' }), page('p2', { siteId: 's1' })], media: [media('m1'), media('m2'), media('m3')], forms: [form('f1', { newCount: 2 }), form('f2', { newCount: 1 })] });
    const numbers = await screen.findByRole('region', { name: 'The site in numbers' });
    await waitFor(() => expect(numbers.textContent).toContain('3'));
    expect(numbers.textContent).toContain('1 published');
    expect(numbers.textContent).toContain('3 new submissions');
    await waitFor(() => expect(numbers.textContent).toMatch(/Forms.*2/));
  });

  it('leaves out the forms numbers without site:forms or site:edit', async () => {
    await renderSite('/s1', { pages: [home()] }, ['site:read']);
    const numbers = await screen.findByRole('region', { name: 'The site in numbers' });
    expect(numbers.textContent).not.toContain('Forms');
  });

  it('says the known build warnings in plain words with the section that fixes them', async () => {
    const { fake } = await renderSite('/s1', { ...live, pages: [home({ state: 'published' })], versions: [version('v2', 2, { active: true, warnings: ['The site has no baseUrl: sitemap.xml is left out'] })] });
    const warnings = await screen.findByRole('region', { name: 'Warnings of the latest version' });
    expect(within(warnings).getByText('The site has no public address, so no sitemap was made. Set it in Settings → Address.')).toBeTruthy();
    fireEvent.click(within(warnings).getByRole('button', { name: 'Set the public address' }));
    expect(fake.state.path).toBe('/s1?tab=settings&section=address');
  });

  it('says the other kinds of build warning in plain words too, naming the page, with a link to where it is fixed', async () => {
    const texts = [
      'Menu main is not in the bundle',
      'Page /about, block b1: media m9 is missing or is not an image',
      'Page /about has a path the site cannot serve and is skipped',
      'Page /x, block b: form f is not in the bundle',
      'Page /x, block b: the field "z" is not a usable field of the collection',
      'Page /x, block b: unknown block type "foo"',
    ];
    const { fake } = await renderSite('/s1', { ...live, pages: [home({ state: 'published' })], versions: [version('v2', 2, { active: true, warnings: [...texts, 'Something the Console has never seen'] })] });
    const warnings = await screen.findByRole('region', { name: 'Warnings of the latest version' });
    fireEvent.click(within(warnings).getByRole('button', { name: 'Show all 7 warnings' }));
    const lines = within(warnings).getAllByRole('listitem').map(li => li.textContent ?? '');
    expect(lines[0]).toContain('A menu used by the site no longer exists');
    expect(lines[1]).toContain('An image on /about is missing');
    expect(lines[2]).toContain('The page /about has an address the site cannot serve');
    expect(lines[3]).toContain('A form on a page no longer exists');
    expect(lines[4]).toContain('A data block uses a field the collection does not have');
    expect(lines[5]).toBe('A block of an unknown kind was left out.');
    expect(lines[6]).toBe('Something the Console has never seen');
    fireEvent.click(within(warnings).getByRole('button', { name: 'Open Menus' }));
    expect(fake.state.path).toBe('/s1?tab=menus');
  });

  it('shows the build warnings of the newest version as text, and nothing without any', async () => {
    await renderSite('/s1', { ...live, pages: [home({ state: 'published' })], versions: [version('v2', 2, { active: true, warnings: ['<b>Page /a</b>: the video was skipped'] })] });
    const warnings = await screen.findByRole('region', { name: 'Warnings of the latest version' });
    expect(within(warnings).getByText('<b>Page /a</b>: the video was skipped')).toBeTruthy();
    expect(warnings.querySelector('b')).toBeNull();
    unmountSite();
    await renderSite('/s1', { ...live, pages: [home({ state: 'published' })], versions: [version('v2', 2, { active: true })] });
    await screen.findByRole('region', { name: 'Status' });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Warnings of the latest version' })).toBeNull());
  });
});
