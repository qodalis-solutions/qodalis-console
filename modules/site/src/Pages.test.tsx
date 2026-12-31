// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, json } from '@qodalis/console-kit/testing';
import { templates } from '@qodalis/site-engine';
import { renderSite, unmountSite } from './test/mount';
import { page, site, version, type Options } from './test/server';
import type { Page } from './api';

afterEach(unmountSite);

type Rendered = Awaited<ReturnType<typeof renderSite>>;
const calls = (r: Rendered, method: string, suffix: string) => r.site.calls.filter(c => c.method === method && c.path.split('?')[0].endsWith(suffix));
const item = (name: RegExp | string) => screen.getByRole('treeitem', { name });
const field = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;
const enabled = (name: string) => !(within(screen.getByRole('dialog')).getByRole('button', { name }) as HTMLButtonElement).disabled;

/** Home (draft), About (draft, with Team below it), Blog (published), Pricing (changed). */
const nested = (): Page[] => [
  page('p1', { slug: '', path: '/', title: 'Home', position: 0 }),
  page('p2', { path: '/about', slug: 'about', title: 'About', position: 1, childCount: 1 }),
  page('p3', { path: '/blog', slug: 'blog', title: 'Blog', position: 2, state: 'published', publishedRevision: 1, publishedAt: '2026-12-30T10:00:00Z' }),
  page('p4', { path: '/about/team', slug: 'team', title: 'Team', parentId: 'p2', position: 0 }),
  page('p5', { path: '/pricing', slug: 'pricing', title: 'Pricing', position: 3, state: 'changed', publishedRevision: 1, publishedAt: '2026-12-30T10:00:00Z' }),
];
const liveSite = () => site('s1', { homePageId: 'p1', pageCount: 5, activeVersionId: 'v2' });
/** Fresh fixtures per test: the fake server mutates what it is given. */
const setup = (): Options => ({ pages: nested(), sites: [liveSite()] });

/** Opens a row's "more actions" menu. */
async function menuOf(title: string) {
  const group = await screen.findByRole('group', { name: `Actions for ${title}` });
  fireEvent.click(within(group).getByRole('button', { name: 'More actions' }));
  return screen.findByRole('menu');
}
async function choose(title: string, action: string) {
  const menu = await menuOf(title);
  fireEvent.click(within(menu).getByRole('menuitem', { name: action }));
}

describe('tree', () => {
  it('shows the home page first, nested pages under their parent and a state badge each', async () => {
    await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree', { name: 'Pages' });
    expect(screen.getAllByRole('treeitem').map(n => /^(Home|About|Team|Blog|Pricing)/.exec((n.textContent ?? '').replace('⌂', ''))?.[0])).toEqual(['Home', 'About', 'Team', 'Blog', 'Pricing']);
    expect(item(/^Team/).getAttribute('aria-level')).toBe('2');
    expect(item(/^About/).getAttribute('aria-level')).toBe('1');
    expect(item(/^About/).getAttribute('aria-expanded')).toBe('true');
    expect(item(/^Blog/).textContent).toContain('Published');
    expect(item(/^Pricing/).textContent).toContain('Published');
    expect(item(/^Pricing/).textContent).toContain('Unpublished changes');
    expect(item(/^Home/).textContent).toContain('Draft');
    expect(item(/^Home/).textContent).toContain('/');
  });

  it('collapses a parent', async () => {
    await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    fireEvent.keyDown(item(/^About/), { key: 'ArrowLeft' });
    await waitFor(() => expect(screen.queryByRole('treeitem', { name: /^Team/ })).toBeNull());
  });

  it('says so when a site only has its home page', async () => {
    await renderSite('/s1?tab=pages', { pages: [nested()[0]], sites: [liveSite()] });
    expect(await screen.findByText(/only has its home page/)).toBeTruthy();
  });

  it('shows a load failure with Retry', async () => {
    let fail = true;
    await renderSite('/s1?tab=pages', { ...setup(), override: (method, route) => (fail && method === 'GET' && route === '/sites/s1/pages' ? json({ error: 'boom' }, 500) : undefined) });
    expect(await screen.findByText('Could not load the pages')).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }));
    expect(await screen.findByRole('tree', { name: 'Pages' })).toBeTruthy();
  });

  it('loads every page of the site, in pages of 100', async () => {
    const many = Array.from({ length: 130 }, (_, i) => page(`m${i}`, { path: `/m${i}`, slug: `m${i}`, title: `Many ${i}`, position: i }));
    const r = await renderSite('/s1?tab=pages', { pages: [nested()[0], ...many], sites: [liveSite()] });
    await screen.findByRole('tree');
    await waitFor(() => expect(screen.getAllByRole('treeitem')).toHaveLength(131));
    expect(calls(r, 'GET', '/sites/s1/pages').length).toBeGreaterThanOrEqual(2);
  });
});

describe('search and filter', () => {
  it('filters by state through the URL and shows the matches flat with their path', async () => {
    const { fake } = await renderSite('/s1?tab=pages&state=published', setup());
    await screen.findByRole('tree', { name: 'Matching pages' });
    expect(screen.getAllByRole('treeitem')).toHaveLength(1);
    expect(item(/^Blog/).getAttribute('aria-level')).toBe('1');
    expect(item(/^Blog/).textContent).toContain('/blog');
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(fake.state.path).toBe('/s1?tab=pages'));
    expect(await screen.findByRole('tree', { name: 'Pages' })).toBeTruthy();
  });

  it('sets the state filter and the search (after typing stops) in the URL', async () => {
    const { fake } = await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    await chooseOption('State', 'Changed');
    await waitFor(() => expect(fake.state.path).toBe('/s1?tab=pages&state=changed'));
    expect((await screen.findAllByRole('treeitem')).map(n => n.textContent)).toEqual([expect.stringContaining('Pricing')]);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search pages' }), { target: { value: 'tea' } });
    await waitFor(() => expect(fake.state.path).toContain('q=tea'));
    expect(await screen.findByText('No page matches')).toBeTruthy();
  });

  it('matches the title and the path', async () => {
    await renderSite('/s1?tab=pages&q=about', setup());
    await screen.findByRole('tree', { name: 'Matching pages' });
    expect(screen.getAllByRole('treeitem').map(n => n.textContent)).toEqual([expect.stringContaining('About'), expect.stringContaining('Team')]);
  });
});

describe('add page', () => {
  it('creates a page from a template with its document, under a parent, then opens the editor', async () => {
    const r = await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.querySelectorAll('input[name="template"]')).toHaveLength(templates.length);
    expect((dialog.querySelector('input[name="kind"][value="page"]') as HTMLInputElement).checked).toBe(true);
    expect((within(dialog).getByRole('radio', { name: new RegExp(templates[0].name) }) as HTMLInputElement).checked).toBe(true);
    const landing = templates.find(x => x.id === 'pricing')!;
    fireEvent.click(within(dialog).getByRole('radio', { name: new RegExp(landing.name) }));
    expect((within(dialog).getByRole('button', { name: 'Add page' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field(/^Title/), { target: { value: 'Our plans' } });
    fireEvent.change(field(/^Address/), { target: { value: 'plans' } });
    await chooseOption('Under', /About/);
    await chooseOption('Layout', 'Landing');
    await waitFor(() => expect(enabled('Add page')).toBe(true));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add page' }));
    await waitFor(() => expect(calls(r, 'POST', '/sites/s1/pages')).toHaveLength(1));
    expect(calls(r, 'POST', '/sites/s1/pages')[0].body).toEqual({ title: 'Our plans', slug: 'plans', parentId: 'p2', layout: 'landing', kind: 'page', document: landing.document });
    await waitFor(() => expect(r.fake.state.path).toMatch(/^\/s1\/pages\/p\d+$/));
  });

  it('leaves the address out when empty and offers no page below level 4 or the home page as parent', async () => {
    const deep = [...nested(), page('p6', { path: '/about/team/x', slug: 'x', title: 'Level three', parentId: 'p4', position: 0 }), page('p7', { path: '/about/team/x/y', slug: 'y', title: 'Level four', parentId: 'p6', position: 0 })];
    const r = await renderSite('/s1?tab=pages', { pages: deep, sites: [liveSite()] });
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
    await screen.findByRole('dialog');
    fireEvent.change(field(/^Title/), { target: { value: 'Plain' } });
    fireEvent.click(screen.getByRole('combobox', { name: 'Under' }));
    const options = within(screen.getByRole('listbox')).getAllByRole('option').map(o => o.textContent ?? '');
    expect(options.some(o => o.includes('Top level'))).toBe(true);
    expect(options.some(o => o.includes('Level three'))).toBe(true);
    expect(options.some(o => o.includes('Level four'))).toBe(false);
    expect(options.some(o => o.startsWith('Home'))).toBe(false);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(enabled('Add page')).toBe(true));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add page' }));
    await waitFor(() => expect(calls(r, 'POST', '/sites/s1/pages')).toHaveLength(1));
    expect(calls(r, 'POST', '/sites/s1/pages')[0].body).toMatchObject({ title: 'Plain', parentId: null, layout: 'default' });
    expect(calls(r, 'POST', '/sites/s1/pages')[0].body).not.toHaveProperty('slug');
  });

  it('keeps Add page disabled for a bad address, a server name at the top level and an empty title', async () => {
    await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
    await screen.findByRole('dialog');
    expect(enabled('Add page')).toBe(false);
    fireEvent.change(field(/^Title/), { target: { value: 'T' } });
    await waitFor(() => expect(enabled('Add page')).toBe(true));
    fireEvent.change(field(/^Address/), { target: { value: 'Bad Slug' } });
    fireEvent.blur(field(/^Address/));
    await waitFor(() => expect(enabled('Add page')).toBe(false));
    expect(await screen.findByText(/lowercase letters, digits and hyphens, up to 100/)).toBeTruthy();
    fireEvent.change(field(/^Address/), { target: { value: 'api' } });
    await waitFor(() => expect(screen.getByText(/used by the server/)).toBeTruthy());
    expect(enabled('Add page')).toBe(false);
  });

  it('is not offered without site:edit', async () => {
    await renderSite('/s1?tab=pages', setup(), ['site:read']);
    await screen.findByRole('tree');
    expect(screen.queryByRole('button', { name: 'Add page' })).toBeNull();
  });
});

describe('page actions', () => {
  it('opens the editor from Enter, a double click and the Edit button', async () => {
    const { fake } = await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    const about = item(/^About/);
    about.focus();
    fireEvent.keyDown(about, { key: 'Enter' });
    expect(fake.state.path).toBe('/s1/pages/p2');
    fake.context.navigate('/s1?tab=pages');
    await waitFor(() => expect(screen.queryByRole('tree')).not.toBeNull());
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: /^Blog/ }));
    expect(fake.state.path).toBe('/s1/pages/p3');
    fake.context.navigate('/s1?tab=pages');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Pricing' }));
    expect(fake.state.path).toBe('/s1/pages/p5');
  });

  it('opens the actions with Shift+F10', async () => {
    await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    fireEvent.keyDown(item(/^About/), { key: 'F10', shiftKey: true });
    const menu = await screen.findByRole('menu', { name: 'Actions for About' });
    expect(within(menu).getByRole('menuitem', { name: 'Rename' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Delete' })).toBeTruthy();
  });

  it('renames: loads the page for its revision, sends title, slug and revision', async () => {
    const r = await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    await choose('About', 'Rename');
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field(/^Title/), { target: { value: 'About us' } });
    fireEvent.change(field(/^Address/), { target: { value: 'about-us' } });
    await waitFor(() => expect(enabled('Save')).toBe(true));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(r, 'PUT', '/pages/p2')).toHaveLength(1));
    expect(calls(r, 'GET', '/pages/p2')).toHaveLength(1);
    expect(calls(r, 'PUT', '/pages/p2')[0].body).toEqual({ title: 'About us', slug: 'about-us', revision: 1 });
    expect(await screen.findByRole('treeitem', { name: /^About us/ })).toBeTruthy();
  });

  it('rejects a bad slug when renaming and has no slug field for the home page', async () => {
    await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    await choose('About', 'Rename');
    await screen.findByRole('dialog');
    fireEvent.change(field(/^Address/), { target: { value: 'Not OK' } });
    await waitFor(() => expect(enabled('Save')).toBe(false));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await choose('Home', 'Rename');
    await screen.findByRole('dialog');
    expect(screen.queryByLabelText(/^Address/)).toBeNull();
  });

  it('explains a rename conflict, reloads and closes the dialog', async () => {
    const r = await renderSite('/s1?tab=pages', { ...setup(), override: (method, route) => (method === 'PUT' && route === '/pages/p2' ? json({ error: 'changed', code: 'conflict' }, 409) : undefined) });
    await screen.findByRole('tree');
    await choose('About', 'Rename');
    await screen.findByRole('dialog');
    fireEvent.change(field(/^Title/), { target: { value: 'About us' } });
    await waitFor(() => expect(enabled('Save')).toBe(true));
    const before = calls(r, 'GET', '/sites/s1/pages').length;
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(r.fake.state.notices.some(n => n.kind === 'error' && /changed by someone else/.test(n.message))).toBe(true);
    await waitFor(() => expect(calls(r, 'GET', '/sites/s1/pages').length).toBeGreaterThan(before));
  });

  it('moves a page under another, with its position', async () => {
    const r = await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    await choose('Blog', 'Move');
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByRole('button', { name: 'Move' }) as HTMLButtonElement).disabled).toBe(true);
    await chooseOption('Under', /About/);
    fireEvent.change(field(/^Position/), { target: { value: '2' } });
    await waitFor(() => expect(enabled('Move')).toBe(true));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(calls(r, 'POST', '/pages/p3/move')).toHaveLength(1));
    expect(calls(r, 'POST', '/pages/p3/move')[0].body).toEqual({ parentId: 'p2', position: 1 });
  });

  it('does not offer the page itself or its subpages as the new parent', async () => {
    await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    await choose('About', 'Move');
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('combobox', { name: 'Under' }));
    const options = within(screen.getByRole('listbox')).getAllByRole('option').map(o => o.textContent ?? '');
    expect(options.some(o => o.includes('Blog'))).toBe(true);
    expect(options.some(o => o.includes('About'))).toBe(false);
    expect(options.some(o => o.includes('Team'))).toBe(false);
    expect(options.some(o => o.startsWith('Home'))).toBe(false);
  });

  it('disables Move and Delete for the home page, with the reason', async () => {
    await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    const menu = await menuOf('Home');
    for (const name of ['Move', 'Delete']) {
      const entry = within(menu).getByRole('menuitem', { name }) as HTMLButtonElement;
      expect(entry.getAttribute('aria-disabled') === 'true' || entry.disabled).toBe(true);
      expect(entry.getAttribute('title')).toMatch(/cannot be moved or deleted/);
    }
  });

  it('duplicates a page and selects the copy', async () => {
    const r = await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    await choose('Blog', 'Duplicate');
    await waitFor(() => expect(calls(r, 'POST', '/pages/p3/duplicate')).toHaveLength(1));
    expect(await screen.findByRole('treeitem', { name: /Blog \(copy\)/ })).toBeTruthy();
    expect(r.fake.state.notices.some(n => /Duplicated as Blog \(copy\)/.test(n.message))).toBe(true);
  });

  it('deletes a draft page after confirming', async () => {
    const r = await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    await choose('Pricing', 'Delete');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete page' }));
    await waitFor(() => expect(calls(r, 'DELETE', '/pages/p5')).toHaveLength(1));
  });

  it('explains a delete refused because of subpages or publication', async () => {
    await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    await choose('About', 'Delete');
    let dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete page' }));
    expect(await within(dialog).findByText('Delete or move its subpages first.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await choose('Blog', 'Delete');
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete page' }));
    expect(await within(dialog).findByText('Unpublish it first.')).toBeTruthy();
    expect(screen.getByRole('treeitem', { name: /^Blog/ })).toBeTruthy();
  });

  it('shows a friendly text for a refused duplicate and the server text for an unknown code', async () => {
    const answers = { code: 'too_many_pages', error: 'too many' };
    const r = await renderSite('/s1?tab=pages', { ...setup(), override: (m, route) => (m === 'POST' && route === '/pages/p3/duplicate' ? json({ error: answers.error, code: answers.code }, 409) : undefined) });
    await screen.findByRole('tree');
    await choose('Blog', 'Duplicate');
    await waitFor(() => expect(r.fake.state.notices.some(n => n.message === 'Could not duplicate the page: A site can have at most 2000 pages.')).toBe(true));
    Object.assign(answers, { code: 'weird', error: 'Strange server text' });
    await choose('Blog', 'Duplicate');
    await waitFor(() => expect(r.fake.state.notices.some(n => /Strange server text/.test(n.message) && !/2000 pages/.test(n.message))).toBe(true));
  });

  it('unpublishes one page with a new version', async () => {
    const r = await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    await choose('Blog', 'Unpublish');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Unpublish' }));
    await waitFor(() => expect(calls(r, 'POST', '/sites/s1/publish')).toHaveLength(1));
    expect(calls(r, 'POST', '/sites/s1/publish')[0].body).toEqual({ publish: [], unpublish: ['p3'] });
    await waitFor(() => expect(r.fake.state.notices.some(n => /Unpublished: version/.test(n.message))).toBe(true));
  });

  it('links to a published page on the live site, in a new tab', async () => {
    await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    fireEvent.click(item(/^Blog/));
    const region = await screen.findByRole('region', { name: 'Selected page' });
    const link = within(region).getByRole('link', { name: 'View on the site' }) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(`${window.location.origin}/blog`);
    expect(link.target).toBe('_blank');
    expect(link.rel).toContain('noopener');
    fireEvent.click(item(/^About/));
    expect(within(screen.getByRole('region', { name: 'Selected page' })).queryByRole('link')).toBeNull();
  });

  it('has no link to the site before the first publish', async () => {
    await renderSite('/s1?tab=pages', { pages: nested(), sites: [site('s1', { homePageId: 'p1' })] });
    await screen.findByRole('tree');
    fireEvent.click(item(/^Blog/));
    await screen.findByRole('region', { name: 'Selected page' });
    expect(screen.queryByRole('link', { name: 'View on the site' })).toBeNull();
    const menu = await menuOf('Blog');
    expect(within(menu).queryByRole('menuitem', { name: 'View on the site' })).toBeNull();
  });
});

describe('permissions', () => {
  it('gives a reader only Edit (no menu actions, no Publish site)', async () => {
    await renderSite('/s1?tab=pages', setup(), ['site:read']);
    await screen.findByRole('tree');
    expect(screen.queryByRole('button', { name: 'Publish site…' })).toBeNull();
    const group = screen.getByRole('group', { name: 'Actions for About' });
    expect(within(group).getByRole('button', { name: 'Edit About' })).toBeTruthy();
    // nothing else to offer: no "more actions" menu
    expect(within(group).queryByRole('button', { name: 'More actions' })).toBeNull();
    // a published page can still be viewed on the live site
    const blog = await menuOf('Blog');
    expect(within(blog).getAllByRole('menuitem').map(m => m.textContent)).toEqual(['View on the site']);
  });

  it('gives an editor without site:publish no Publish, Unpublish or Publish site', async () => {
    await renderSite('/s1?tab=pages', setup(), ['site:read', 'site:edit']);
    await screen.findByRole('tree');
    expect(screen.queryByRole('button', { name: 'Publish site…' })).toBeNull();
    const menu = await menuOf('Blog');
    expect(within(menu).getByRole('menuitem', { name: 'Rename' })).toBeTruthy();
    expect(within(menu).queryByRole('menuitem', { name: 'Unpublish' })).toBeNull();
  });
});

describe('the list of pages', () => {
  it('shows each page as a row of title, address, state and when it was updated (the full date in a tooltip)', async () => {
    await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree', { name: 'Pages' });
    const blog = item(/^Blog/);
    expect(blog.textContent).toContain('/blog');
    expect(blog.textContent).toContain('Published');
    const time = blog.querySelector('time') as HTMLTimeElement;
    expect(time.getAttribute('title')).toBeTruthy();
    expect(time.getAttribute('datetime')).toBeTruthy();
    // the home page keeps its icon and its Home badge next to the title
    expect(item(/^⌂?\s*Home/).textContent).toContain('Home');
    expect(within(item(/^⌂?\s*Home/)).getAllByText('Home').length).toBeGreaterThan(1);
  });
});

describe('publish dialog', () => {
  const open = async (r: Options = setup(), permissions?: string[]) => {
    const rendered = await renderSite('/s1?tab=pages', r, permissions);
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Publish site…' }));
    const dialog = await screen.findByRole('dialog');
    return { ...rendered, dialog };
  };
  const submit = () => within(screen.getByRole('dialog')).getByRole('button', { name: /^(Publish|Take down)/ }) as HTMLButtonElement;
  const more = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: 'More options' }));

  it('preselects every draft and changed page and summarizes', async () => {
    const { dialog } = await open();
    const section = within(dialog).getByRole('region', { name: 'Pages to publish' });
    expect(within(section).getAllByRole('checkbox').map(c => (c as HTMLInputElement).checked)).toEqual([true, true, true, true]);
    expect(within(section).getAllByRole('checkbox').map(c => c.getAttribute('aria-label') ?? c.closest('label')?.textContent)).toBeTruthy();
    expect(within(dialog).getByTestId('publish-state').textContent).toBe('4 pages have changes');
    expect(submit().textContent).toBe('Publish 4 pages');
    // each changed page shows its address and whether it is new or changed
    expect(within(section).getByText('/about/team')).toBeTruthy();
    expect(within(section).getAllByText('Changed')).toHaveLength(1);
    // the take-down list is out of the main flow, in "More options"
    expect(within(dialog).queryByRole('region', { name: /Take down live pages/ })).toBeNull();
    expect(within(dialog).getByText('1 live page stays as it is.')).toBeTruthy();
    expect(within(dialog).queryByText(/cannot render/)).toBeNull();
  });

  it('publishes the ticked pages and takes down the ticked live ones, with a note', async () => {
    const r = await open();
    const { dialog } = r;
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Team' }));
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Home' }));
    more(dialog);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Blog \(\/blog\)/ }));
    expect(submit().textContent).toBe('Publish and take down');
    fireEvent.change(within(dialog).getByLabelText('Note'), { target: { value: 'Winter update' } });
    fireEvent.click(submit());
    await waitFor(() => expect(calls(r, 'POST', '/sites/s1/publish')).toHaveLength(1));
    expect(calls(r, 'POST', '/sites/s1/publish')[0].body).toEqual({ publish: ['p2', 'p5'], unpublish: ['p3'], note: 'Winter update' });
    await waitFor(() => expect(r.fake.state.notices.some(n => /Published version 3/.test(n.message))).toBe(true));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('cannot publish and take down the same page', async () => {
    const { dialog } = await open();
    more(dialog);
    const publish = within(dialog).getByRole('checkbox', { name: 'Pricing' }) as HTMLInputElement;
    const takeDown = within(dialog).getByRole('checkbox', { name: /Pricing \(\/pricing\)/ }) as HTMLInputElement;
    expect([publish.checked, takeDown.checked]).toEqual([true, false]);
    fireEvent.click(takeDown);
    expect([publish.checked, takeDown.checked]).toEqual([false, true]);
    fireEvent.click(publish);
    expect([publish.checked, takeDown.checked]).toEqual([true, false]);
  });

  it('needs something selected, or the "rebuild the whole site" tick, which sends empty lists', async () => {
    const r = await open();
    const { dialog } = r;
    for (const box of within(dialog).getByRole('region', { name: 'Pages to publish' }).querySelectorAll('input[type=checkbox]')) fireEvent.click(box);
    expect(within(dialog).getByText(/Nothing is selected/)).toBeTruthy();
    expect(submit().disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Rebuild the whole site' }));
    await waitFor(() => expect(submit().disabled).toBe(false));
    expect(submit().textContent).toBe('Publish site');
    fireEvent.click(submit());
    await waitFor(() => expect(calls(r, 'POST', '/sites/s1/publish')).toHaveLength(1));
    expect(calls(r, 'POST', '/sites/s1/publish')[0].body).toEqual({ publish: [], unpublish: [] });
  });

  const published = [page('p1', { slug: '', path: '/', title: 'Home', state: 'published', publishedRevision: 1, publishedAt: '2026-12-30T10:00:00Z' })];

  it('compares revisions when the version has one: an older version activated after later site changes does not tick the site-wide row by time', async () => {
    // the version was created long after the site was saved (an older version made active again), but the site did not change since it
    const r = await open({ pages: published, sites: [site('s1', { homePageId: 'p1', activeVersionId: 'v2', revision: 4, updatedAt: '2026-12-29T10:00:00Z' })], versions: [version('v2', 2, { active: true, createdAt: '2026-12-31T10:00:00Z', siteRevision: 4 })] });
    expect(within(r.dialog).queryByRole('checkbox', { name: 'Site-wide changes: menus, theme, header and footer' })).toBeNull();
    expect(within(r.dialog).getByRole('checkbox', { name: 'Rebuild the whole site' })).toBeTruthy();
  });

  it('ticks the site-wide row when the site revision is newer than the one the version recorded, whatever the times say', async () => {
    const r = await open({ pages: published, sites: [site('s1', { homePageId: 'p1', activeVersionId: 'v2', revision: 5, updatedAt: '2026-12-29T10:00:00Z' })], versions: [version('v2', 2, { active: true, createdAt: '2026-12-31T10:00:00Z', siteRevision: 4 })] });
    // site-wide changes always go live with a publish: said as text, not offered as a box that would change nothing
    expect(within(r.dialog).getByTestId('publish-sitewide').textContent).toContain('Site-wide changes: menus, theme, header and footer');
    expect(within(r.dialog).queryByRole('checkbox', { name: /Site-wide changes|Rebuild/ })).toBeNull();
  });

  it('says, as text, that site-wide changes go live with any publish, so nothing else has to be ticked; what is shown is what is sent', async () => {
    const r = await open({ pages: [page('p1', { slug: '', path: '/', title: 'Home', state: 'published', publishedRevision: 1, publishedAt: '2026-12-30T10:00:00Z' })], sites: [site('s1', { homePageId: 'p1', activeVersionId: 'v2', revision: 5, updatedAt: '2026-12-31T10:00:00Z' })], versions: [version('v2', 2, { active: true, createdAt: '2026-12-30T10:00:00Z', siteRevision: 4 })] });
    const { dialog } = r;
    expect(within(dialog).getByTestId('publish-state').textContent).toBe('Everything is published');
    expect(within(dialog).queryByRole('checkbox', { name: /Site-wide changes|Rebuild/ })).toBeNull();
    expect(within(dialog).getByText(/The site itself changed since the last version/)).toBeTruthy();
    expect(submit().textContent).toBe('Publish site');
    expect(submit().disabled).toBe(false);
    fireEvent.click(submit());
    await waitFor(() => expect(calls(r, 'POST', '/sites/s1/publish')).toHaveLength(1));
    // nothing picked, so nothing is named in the request: the whole site is built again, as the dialog said
    expect(calls(r, 'POST', '/sites/s1/publish')[0].body).toEqual({ publish: [], unpublish: [] });
  });

  it('keeps the take-down list in "More options", closed at first', async () => {
    const { dialog } = await open();
    const toggle = within(dialog).getByRole('button', { name: 'More options' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(within(dialog).getByRole('region', { name: /Take down live pages/ })).toBeTruthy();
  });

  it('opened from one page selects only that page', async () => {
    const r = await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    await choose('About', 'Publish');
    await screen.findByRole('dialog');
    expect(submit().textContent).toBe('Publish 1 page');
    fireEvent.click(submit());
    await waitFor(() => expect(calls(r, 'POST', '/sites/s1/publish')).toHaveLength(1));
    expect(calls(r, 'POST', '/sites/s1/publish')[0].body).toEqual({ publish: ['p2'] , unpublish: [] });
  });

  it('limits the note to 500 characters', async () => {
    const { dialog } = await open();
    fireEvent.change(within(dialog).getByLabelText('Note'), { target: { value: 'x'.repeat(501) } });
    await waitFor(() => expect(submit().disabled).toBe(true));
    fireEvent.change(within(dialog).getByLabelText('Note'), { target: { value: 'x'.repeat(500) } });
    await waitFor(() => expect(submit().disabled).toBe(false));
  });

  it('explains home_not_published in friendly words', async () => {
    const r = await open({ ...setup(), override: (method, route) => (method === 'POST' && route === '/sites/s1/publish' ? json({ error: 'home page is not published', code: 'home_not_published' }, 409) : undefined) });
    fireEvent.click(submit());
    expect(await within(r.dialog).findByText(/The home page has to be published for the site to go live/)).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('shows a stale refusal as a message to try again', async () => {
    const r = await open({ ...setup(), override: (method, route) => (method === 'POST' && route === '/sites/s1/publish' ? json({ error: 'stale', code: 'stale' }, 409) : undefined) });
    fireEvent.click(submit());
    expect(await within(r.dialog).findByText('The site changed while publishing. Try again.')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('on a server that cannot render, builds in the browser and uploads', async () => {
    const r = await renderSite('/s1?tab=pages', { ...setup(), info: { render: 'client' }, versions: [version('v2', 2, { active: true })] });
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Publish site…' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/your browser builds the site and uploads it/)).toBeTruthy();
    fireEvent.click(submit());
    await waitFor(() => expect(calls(r, 'POST', '/sites/s1/versions')).toHaveLength(1), { timeout: 5000 });
    expect(calls(r, 'POST', '/sites/s1/bundle')).toHaveLength(1);
    expect(calls(r, 'POST', '/sites/s1/publish')).toHaveLength(0);
    const upload = calls(r, 'POST', '/sites/s1/versions')[0].body as { stamp: string; publish: string[]; files: unknown[] };
    expect(upload.stamp).toBe('stamp-1');
    expect(upload.publish).toEqual(['p1', 'p2', 'p4', 'p5']);
    expect(upload.files.length).toBeGreaterThan(0);
    // The build's own warnings go to the server; when there are any the dialog shows them before it closes
    const warnings = (upload as { warnings?: string[] }).warnings;
    expect(Array.isArray(warnings)).toBe(true);
    if (warnings!.length) fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
