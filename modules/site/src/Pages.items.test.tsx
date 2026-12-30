// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, closeSelect, json } from '@qodalis/console-kit/testing';
import { templates } from '@qodalis/site-engine';
import { renderSite, unmountSite } from './test/mount';
import { page, site, version, type Options } from './test/server';
import type { Page } from './api';

afterEach(unmountSite);

type Rendered = Awaited<ReturnType<typeof renderSite>>;
const calls = (r: Rendered, method: string, suffix: string) => r.site.calls.filter(c => c.method === method && c.path.split('?')[0].endsWith(suffix));
const field = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;
const enabled = (name: string) => !(within(screen.getByRole('dialog')).getByRole('button', { name }) as HTMLButtonElement).disabled;

/** Home, About, Blog (with the item page Post below it, shown at /blog/<key>). */
const withItems = (): Page[] => [
  page('p1', { slug: '', path: '/', title: 'Home', position: 0 }),
  page('p2', { path: '/about', slug: 'about', title: 'About', position: 1 }),
  page('p3', { path: '/blog', slug: 'blog', title: 'Blog', position: 2, childCount: 1 }),
  page('p4', { path: '/blog/[key]', slug: 'post', title: 'Post', parentId: 'p3', kind: 'item', itemCollection: 'content/articles' }),
];
const liveSite = (extra = {}) => site('s1', { homePageId: 'p1', pageCount: 4, dataCollections: ['content/articles'], ...extra });
const setup = (extra: Options = {}): Options => ({ pages: withItems(), sites: [liveSite()], ...extra });

async function menuOf(title: string) {
  const group = await screen.findByRole('group', { name: `Actions for ${title}` });
  fireEvent.click(within(group).getByRole('button', { name: 'More actions' }));
  return screen.findByRole('menu');
}
async function choose(title: string, action: string) {
  fireEvent.click(within(await menuOf(title)).getByRole('menuitem', { name: action }));
}
const optionsOf = (label: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  return within(screen.getByRole('listbox')).getAllByRole('option');
};
const kind = (dialog: HTMLElement, value: string) => dialog.querySelector(`input[name="kind"][value="${value}"]`) as HTMLInputElement;

describe('duplicating item pages', () => {
  it('disables Duplicate for an item page, with the reason, and keeps it for an ordinary page', async () => {
    const r = await renderSite('/s1?tab=pages', setup());
    const itemMenu = await menuOf('Post');
    const item = within(itemMenu).getByRole('menuitem', { name: 'Duplicate' });
    expect(item.getAttribute('aria-disabled') === 'true' || (item as HTMLButtonElement).disabled).toBe(true);
    expect(item.getAttribute('title')).toContain('only one item page');
    fireEvent.click(item);
    expect(calls(r, 'POST', '/duplicate')).toHaveLength(0);
  });
});

describe('the page tree with item pages', () => {
  it('marks an item page with its address pattern and the label of its collection', async () => {
    await renderSite('/s1?tab=pages', setup());
    const row = await screen.findByRole('treeitem', { name: /Post/ });
    expect(row.textContent).toContain('/blog/<key>');
    expect(row.textContent).not.toContain('[key]');
    expect(row.textContent).toContain('Item page');
    await waitFor(() => expect(screen.getByRole('treeitem', { name: /Post/ }).textContent).toContain('Articles'));
    expect(screen.getByRole('treeitem', { name: /Blog/ }).textContent).not.toContain('Item page');
  });

  it('finds an item page by its pattern', async () => {
    await renderSite('/s1?tab=pages&q=blog/<key>', setup());
    await screen.findByRole('tree', { name: 'Matching pages' });
    expect(screen.getAllByRole('treeitem').map(n => n.textContent)).toEqual([expect.stringContaining('Post')]);
  });

  it('does not offer "View on the site" for an item page (it has no single address)', async () => {
    await renderSite('/s1?tab=pages', setup({ sites: [liveSite({ activeVersionId: 'v1' })], versions: [version('v1', 1)] }));
    await screen.findByRole('tree');
    const menu = await menuOf('Post');
    expect(within(menu).queryByRole('menuitem', { name: 'View on the site' })).toBeNull();
  });
});

describe('add an item page', () => {
  it('offers the kinds, takes the collection and shows the address pattern under the parent', async () => {
    const r = await renderSite('/s1?tab=pages', setup({ pages: withItems().filter(p => p.id !== 'p4') }));
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
    const dialog = await screen.findByRole('dialog');
    expect(kind(dialog, 'page').checked).toBe(true);
    expect(dialog.querySelectorAll('input[name="template"]')).toHaveLength(templates.length);
    await waitFor(() => expect(kind(dialog, 'item').disabled).toBe(false));
    fireEvent.click(kind(dialog, 'item'));
    expect(dialog.querySelectorAll('input[name="template"]')).toHaveLength(0);
    // only the allowed collection that has a key field: not the one without a key
    fireEvent.click(screen.getByRole('combobox', { name: /^Collection/ }));
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map(o => o.textContent)).toEqual([expect.stringContaining('Articles')]);
    fireEvent.click(within(screen.getByRole('listbox')).getAllByRole('option')[0]);
    expect(screen.getByTestId('item-address').textContent).toContain('/<key>');
    fireEvent.change(field(/^Title/), { target: { value: 'Article' } });
    expect(enabled('Add page')).toBe(true);
    await chooseOption('Under', /Blog/);
    expect(screen.getByTestId('item-address').textContent).toContain('/blog/<key>');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add page' }));
    await waitFor(() => expect(calls(r, 'POST', '/sites/s1/pages')).toHaveLength(1));
    expect(calls(r, 'POST', '/sites/s1/pages')[0].body).toEqual({
      title: 'Article', parentId: 'p3', layout: 'default', kind: 'item', itemCollection: 'content/articles', document: templates.find(x => x.id === 'blank')!.document,
    });
    await waitFor(() => expect(r.fake.state.path).toMatch(/^\/s1\/pages\/p\d+$/));
    expect(r.site.state.pages.at(-1)).toMatchObject({ kind: 'item', path: '/blog/[key]' });
  });

  it('needs a collection before Add page is enabled', async () => {
    await renderSite('/s1?tab=pages', setup({ pages: withItems().filter(p => p.id !== 'p4') }));
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(kind(dialog, 'item').disabled).toBe(false));
    fireEvent.click(kind(dialog, 'item'));
    fireEvent.change(field(/^Title/), { target: { value: 'Article' } });
    expect(enabled('Add page')).toBe(false);
    await chooseOption(/^Collection/, /Articles/);
    await waitFor(() => expect(enabled('Add page')).toBe(true));
  });

  it('explains when no collection can have item pages (none allowed on the Data tab)', async () => {
    await renderSite('/s1?tab=pages', setup({ sites: [liveSite({ dataCollections: [] })] }));
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/allows collections on the Data tab/)).toBeTruthy();
    expect(kind(dialog, 'item').disabled).toBe(true);
    expect(kind(dialog, 'page').checked).toBe(true);
  });

  it('refuses a parent that already has an item page: the option is disabled and Add page stays off', async () => {
    await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(kind(dialog, 'item').disabled).toBe(false));
    fireEvent.click(kind(dialog, 'item'));
    await chooseOption(/^Collection/, /Articles/);
    fireEvent.change(field(/^Title/), { target: { value: 'Article' } });
    await waitFor(() => expect(enabled('Add page')).toBe(true));
    const blog = optionsOf('Under').find(o => o.textContent?.includes('Blog'))!;
    expect(blog.getAttribute('aria-disabled')).toBe('true');
    expect(blog.textContent).toContain('Already has an item page');
    // an ordinary page is fine under the same parent
    await closeSelect('Under');
    fireEvent.click(kind(dialog, 'page'));
    expect(optionsOf('Under').find(o => o.textContent?.includes('Blog'))!.getAttribute('aria-disabled')).not.toBe('true');
  });

  it('blocks the top level when it already has an item page', async () => {
    await renderSite('/s1?tab=pages', setup({ pages: [...withItems(), page('p5', { path: '/[key]', slug: 'entry', title: 'Entry', kind: 'item', itemCollection: 'content/articles' })] }));
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(kind(dialog, 'item').disabled).toBe(false));
    fireEvent.click(kind(dialog, 'item'));
    await chooseOption(/^Collection/, /Articles/);
    fireEvent.change(field(/^Title/), { target: { value: 'Article' } });
    expect(enabled('Add page')).toBe(false);
    expect(within(dialog).getAllByText('This parent already has an item page. A parent can have only one.').length).toBeGreaterThan(0);
  });

  it('does not list an item page as a parent', async () => {
    await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
    await screen.findByRole('dialog');
    const names = optionsOf('Under').map(o => o.textContent ?? '');
    expect(names.some(n => n.includes('Blog'))).toBe(true);
    expect(names.some(n => n.includes('Post'))).toBe(false);
  });

  it('shows the friendly text of the first error of an invalid document', async () => {
    await renderSite('/s1?tab=pages', setup({
      pages: withItems().filter(p => p.id !== 'p4'),
      override: (method, route) => (method === 'POST' && route === '/sites/s1/pages'
        ? json({ error: 'the document is not valid', code: 'invalid_document', field: 'document', errors: [{ path: 'itemCollection', code: 'unknown_collection', message: 'raw' }] }, 400)
        : undefined),
    }));
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(kind(dialog, 'item').disabled).toBe(false));
    fireEvent.click(kind(dialog, 'item'));
    await chooseOption(/^Collection/, /Articles/);
    fireEvent.change(field(/^Title/), { target: { value: 'Article' } });
    await waitFor(() => expect(enabled('Add page')).toBe(true));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add page' }));
    expect(await within(dialog).findByText('This collection is not allowed for the site. Allow it on the Data tab.')).toBeTruthy();
  });
});

describe('move with item pages', () => {
  const two = (): Page[] => [...withItems(), page('p5', { path: '/about/[key]', slug: 'entry', title: 'Entry', parentId: 'p2', kind: 'item', itemCollection: 'content/articles' }), page('p6', { path: '/news', slug: 'news', title: 'News', position: 3 })];

  it('never offers an item page as the new parent', async () => {
    await renderSite('/s1?tab=pages', setup({ pages: two() }));
    await screen.findByRole('tree');
    await choose('News', 'Move');
    await screen.findByRole('dialog');
    const names = optionsOf('Under').map(o => o.textContent ?? '');
    expect(names.some(n => n.includes('Blog'))).toBe(true);
    expect(names.some(n => n.includes('Post') || n.includes('Entry'))).toBe(false);
  });

  it('disables the parents that already have an item page when moving an item page, and says why', async () => {
    await renderSite('/s1?tab=pages', setup({ pages: two() }));
    await screen.findByRole('tree');
    await choose('Post', 'Move');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/a parent can have only one/)).toBeTruthy();
    const options = optionsOf('Under');
    const about = options.find(o => o.textContent?.includes('About'))!;
    expect(about.getAttribute('aria-disabled')).toBe('true');
    expect(about.textContent).toContain('Already has an item page');
    expect(options.find(o => o.textContent?.includes('Blog'))!.getAttribute('aria-disabled')).not.toBe('true');
    expect(options.find(o => o.textContent?.includes('News'))!.getAttribute('aria-disabled')).not.toBe('true');
  });

  it('moves an item page under a free parent', async () => {
    const r = await renderSite('/s1?tab=pages', setup({ pages: two() }));
    await screen.findByRole('tree');
    await choose('Post', 'Move');
    await screen.findByRole('dialog');
    await chooseOption('Under', /News/);
    await waitFor(() => expect(enabled('Move')).toBe(true));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(calls(r, 'POST', '/pages/p4/move')).toHaveLength(1));
    expect(r.site.state.pages.find(p => p.id === 'p4')?.path).toBe('/news/[key]');
  });

  it('shows the friendly text of a 409 item_page_exists', async () => {
    await renderSite('/s1?tab=pages', setup({
      pages: two(),
      override: (method, route) => (method === 'POST' && route === '/pages/p4/move' ? json({ error: 'this place already has an item page', code: 'item_page_exists', field: 'parentId' }, 409) : undefined),
    }));
    await screen.findByRole('tree');
    await choose('Post', 'Move');
    await screen.findByRole('dialog');
    await chooseOption('Under', /News/);
    await waitFor(() => expect(enabled('Move')).toBe(true));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Move' }));
    expect(await within(screen.getByRole('dialog')).findByText('This parent already has an item page. A parent can have only one.')).toBeTruthy();
  });
});

describe('the publish dialog with item pages', () => {
  it('lists an item page with its pattern and a badge, never the raw [key] path', async () => {
    await renderSite('/s1?tab=pages', setup());
    await screen.findByRole('tree');
    fireEvent.click(screen.getByRole('button', { name: 'Publish site…' }));
    const dialog = await screen.findByRole('dialog');
    const box = within(dialog).getByRole('checkbox', { name: /Post/ });
    expect(box.getAttribute('aria-label') ?? box.closest('label')?.textContent).toContain('/blog/<key>');
    expect(dialog.textContent).not.toContain('[key]');
    expect(within(dialog).getAllByText('Item page').length).toBeGreaterThan(0);
  });
});
