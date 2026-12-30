// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, chooseOption } from '@qodalis/console-kit/testing';
import { ALL, renderSite, unmountSite } from './test/mount';
import { page, site, type Options } from './test/server';

beforeEach(() => localStorage.clear());
afterEach(() => unmountSite());

const list = (id: string, settings: Record<string, unknown> = {}) => ({ id, type: 'data-list', settings: { collection: 'content/articles', layout: 'cards', titleField: 'title', ...settings } });
const heading = (id: string, text: string) => ({ id, type: 'heading', settings: { text } });
const docOf = (...blocks: Array<{ id: string; type: string; settings: Record<string, unknown> }>) => ({ version: 1 as const, blocks });

/** Home, an ordinary page `pl` at /blog (the list), its item page `pi` (articles) and an ordinary `p2` without children. */
const world = (extra: Partial<Options> = {}): Options => ({
  sites: [site('s1', { homePageId: 'p1', dataCollections: ['content/articles'] })],
  pages: [
    page('p1', { slug: '', path: '/', title: 'Home' }),
    page('pl', { slug: 'blog', path: '/blog', title: 'Blog', childCount: 1, document: docOf(list('l1', { linkTo: 'item', itemPage: { type: 'page', pageId: 'pi' } })) }),
    page('pi', { slug: 'post', path: '/blog/[key]', parentId: 'pl', title: 'Post', kind: 'item', itemCollection: 'content/articles', document: docOf(heading('h1', '{{title}} by us'), { id: 'dt', type: 'data-text', settings: { field: 'body' } }) }),
    page('p2', { slug: 'about', path: '/about', title: 'About', document: docOf(list('l2', { linkTo: 'item' })) }),
  ],
  ...extra,
});

const open = async (id: string, options: Options = world(), permissions = ALL) => {
  const ctx = await renderSite(`/s1/pages/${id}`, options, permissions);
  await screen.findByRole('tree', { name: 'Outline' });
  return ctx;
};
const select = (name: RegExp | string) => fireEvent.click(screen.getByRole('treeitem', { name }));
const frame = () => screen.getByTestId('preview-frame') as HTMLIFrameElement;
const calls = (site: Awaited<ReturnType<typeof open>>['site'], method: string, suffix: string) => site.calls.filter(c => c.method === method && c.path.endsWith(suffix));
const labelOf = (text: string) => screen.getByText(text, { selector: 'label' });

describe('block library', () => {
  it('hides the data text and data image blocks on an ordinary page and offers them on an item page', async () => {
    await open('p2');
    fireEvent.click(screen.getByRole('tab', { name: 'Blocks' }));
    const library = within(screen.getByRole('region', { name: 'Add block' }));
    expect(library.getByRole('button', { name: 'Data list' })).toBeTruthy();
    expect(library.queryByRole('button', { name: 'Data text' })).toBeNull();
    expect(library.queryByRole('button', { name: 'Data image' })).toBeNull();
    unmountSite();
    await open('pi');
    fireEvent.click(screen.getByRole('tab', { name: 'Blocks' }));
    const item = within(screen.getByRole('region', { name: 'Add block' }));
    expect(item.getByRole('button', { name: 'Data text' })).toBeTruthy();
    expect(item.getByRole('button', { name: 'Data image' })).toBeTruthy();
  });
});

describe('data list form', () => {
  it('picks a collection of the site and shows its fields (label, type) limited by type', async () => {
    await open('pl');
    select(/Data list/);
    await waitFor(() => expect(screen.getByLabelText('Collection')).toBeTruthy());
    await chooseOption('Image field', 'Cover (image)');
    expect(screen.getByLabelText('Image field').textContent).toContain('Cover');
    // the title field takes text, number and date, not images or lists
    fireEvent.click(screen.getByLabelText('Title field'));
    const names = screen.getAllByRole('option').map(o => o.textContent ?? '');
    expect(names.some(n => n.includes('Title (text)'))).toBe(true);
    expect(names.some(n => n.includes('Published (date)'))).toBe(true);
    expect(names.some(n => n.includes('Cover'))).toBe(false);
    expect(names.some(n => n.includes('Tags'))).toBe(false);
  });

  it('says so when the site may use no collection and points to the Data tab', async () => {
    await open('p2', world({ sites: [site('s1', { homePageId: 'p1', dataCollections: [] })], pages: [page('p1', { slug: '', path: '/' }), page('p2', { slug: 'about', path: '/about', document: docOf({ id: 'l2', type: 'data-list', settings: {} }) })] }));
    select(/Data list/);
    expect(await screen.findByText(/may not use any collection/)).toBeTruthy();
    expect(screen.getByText(/Data tab/)).toBeTruthy();
  });

  it('disables a field picker until a collection is chosen', async () => {
    await open('p2', world({ pages: [page('p1', { slug: '', path: '/' }), page('p2', { slug: 'about', path: '/about', document: docOf({ id: 'l2', type: 'data-list', settings: {} }) })] }));
    select(/Data list/);
    await waitFor(() => expect(screen.getAllByText('Choose a collection first.').length).toBeGreaterThan(0));
    expect((screen.getByLabelText('Title field') as HTMLButtonElement).disabled).toBe(true);
    await chooseOption('Collection', 'Articles');
    await waitFor(() => expect((screen.getByLabelText('Title field') as HTMLButtonElement).disabled).toBe(false));
  });

  it('keeps a stored field that the collection does not have as an invalid option', async () => {
    await open('pl', world({ pages: [page('p1', { slug: '', path: '/' }), page('pl', { slug: 'blog', path: '/blog', document: docOf(list('l1', { textField: 'gone' })) })] }));
    select(/Data list/);
    expect((await screen.findAllByText(/not a usable field/)).length).toBeGreaterThan(0);
    expect(screen.getByText(/The field gone is not a usable field/)).toBeTruthy();
  });

  it('marks the fields a layout requires: the title for cards, the columns for a table', async () => {
    await open('p2', world({ pages: [page('p1', { slug: '', path: '/' }), page('p2', { slug: 'about', path: '/about', document: docOf(list('l2', { titleField: undefined })) })] }));
    select(/Data list/);
    await waitFor(() => expect(labelOf('Title field').textContent).toContain('*'));
    await chooseOption('Layout', 'Table');
    await waitFor(() => expect(labelOf('Title field').textContent).not.toContain('*'));
    expect(screen.getByText('Table columns').parentElement!.textContent).toContain('*');
  });

  it('hides the value of a filter whose operator is empty or not empty', async () => {
    await open('p2');
    select(/Data list/);
    fireEvent.click(await screen.findByRole('button', { name: /Add item to Filters/ }));
    expect(screen.getByLabelText('Value')).toBeTruthy();
    await chooseOption('Operator', 'Is empty');
    expect(screen.queryByLabelText('Value')).toBeNull();
    await chooseOption('Operator', 'Contains');
    expect(screen.getByLabelText('Value')).toBeTruthy();
  });
});

describe('item page picker', () => {
  it('offers only the item pages of the list collection, with their address pattern', async () => {
    const options = world();
    options.pages!.push(page('po', { slug: 'people', path: '/team/[key]', parentId: 'p2', title: 'People page', kind: 'item', itemCollection: 'datasets/people' }));
    await open('pl', options);
    select(/Data list/);
    fireEvent.click(await screen.findByLabelText('Item page'));
    const names = screen.getAllByRole('option').map(o => o.textContent ?? '');
    expect(names.some(n => n.includes('Post') && n.includes('/blog/<key>'))).toBe(true);
    expect(names.some(n => n.includes('People page'))).toBe(false);
    expect(names.some(n => n.includes('Blog'))).toBe(false);
  });

  it('points out a missing item page and creates it under the page, then selects it', async () => {
    const { site: server } = await open('p2');
    select(/Data list/);
    expect(await screen.findByText('This page has no item page for Articles yet. Create it first.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create item page' }));
    await waitFor(() => expect(calls(server, 'POST', '/sites/s1/pages')).toHaveLength(1));
    expect(calls(server, 'POST', '/sites/s1/pages')[0].body).toMatchObject({ kind: 'item', itemCollection: 'content/articles', parentId: 'p2', title: 'Articles', slug: 'articles' });
    await waitFor(() => expect(screen.queryByText(/has no item page for Articles/)).toBeNull());
    // The pages list is read again before the picker can name the new page
    await waitFor(() => expect(screen.getByLabelText('Item page').textContent).toContain('Articles'));
  });

  it('shows the server refusal when the item page cannot be created', async () => {
    await open('p2', world({ override: (method, route) => (method === 'POST' && route.endsWith('/sites/s1/pages') ? json({ error: 'this place already has an item page', code: 'item_page_exists' }, 409) : undefined) }));
    select(/Data list/);
    fireEvent.click(await screen.findByRole('button', { name: 'Create item page' }));
    expect((await screen.findAllByRole('alert')).some(a => /item page/i.test(a.textContent ?? ''))).toBe(true);
  });

  it('says another item page is there instead of offering a second one', async () => {
    const options = world();
    options.pages!.push(page('po', { slug: 'people', path: '/about/[key]', parentId: 'p2', title: 'People page', kind: 'item', itemCollection: 'datasets/people' }));
    await open('p2', options);
    select(/Data list/);
    expect(await screen.findByText(/already has an item page, for datasets\/people/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create item page' })).toBeNull();
  });

  it('does not offer to create it to a viewer', async () => {
    await open('p2', world(), ['site:read']);
    select(/Data list/);
    expect(await screen.findByText(/has no item page for Articles/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create item page' })).toBeNull();
  });
});

describe('validation with the collections and the page', () => {
  it('words the engine issues of the data blocks', async () => {
    const doc = docOf(list('a', { paged: true }), list('b', { paged: true, collection: 'content/gone' }), { id: 'dt', type: 'data-text', settings: { field: 'body' } });
    await open('p2', world({ pages: [page('p1', { slug: '', path: '/' }), page('p2', { slug: 'about', path: '/about', document: doc })] }));
    select(/Data text/);
    expect(await screen.findByText('This block only works on an item page.')).toBeTruthy();
    // the first list is fine, the second is the one the engine refuses
    fireEvent.click(screen.getAllByRole('treeitem', { name: /Data list/ })[1]);
    expect(await screen.findByText(/Only one list on a page can be split into pages/)).toBeTruthy();
    expect(screen.getAllByText(/not available to the site/).length).toBeGreaterThan(0);
  });

  it('accepts the data text block on an item page (no issue)', async () => {
    await open('pi');
    select(/Data text/);
    await screen.findByText('Field');
    expect(screen.queryByText('This block only works on an item page.')).toBeNull();
  });

  it('refuses a link to a page that is not an item page of the list collection', async () => {
    const options = world();
    options.pages![1] = page('pl', { slug: 'blog', path: '/blog', title: 'Blog', childCount: 1, document: docOf(list('l1', { linkTo: 'item', itemPage: { type: 'page', pageId: 'p2' } })) });
    await open('pl', options);
    select(/Data list/);
    expect(await screen.findByText(/This page is not an item page of the collection of this list/)).toBeTruthy();
  });
});

describe('item page settings', () => {
  it('shows the kind, the collection and the address', async () => {
    await open('pi');
    expect(await screen.findByText(/Item page of Articles — address \/blog\/<key>/)).toBeTruthy();
  });

  it('shows nothing of the kind on an ordinary page', async () => {
    await open('p2');
    expect(screen.queryByText(/Item page of/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Insert field into/ })).toBeNull();
  });
});

describe('insert field', () => {
  const field = () => screen.getByLabelText(/^Text\b/) as HTMLInputElement;
  const menu = async (name: string) => {
    fireEvent.click(await screen.findByRole('button', { name: `Insert field into ${name}` }));
    return screen.findAllByRole('menuitem');
  };

  it('puts the token at the caret, keeps the text around it and puts the caret back after it', async () => {
    await open('pi');
    select(/Heading/);
    const input = field();
    input.focus();
    input.setSelectionRange(2, 2);
    await menu('Text');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Title' }));
    await waitFor(() => expect(field().value).toBe('{{{{title}}title}} by us'));
  });

  it('inserts into the middle of the text and restores focus and caret', async () => {
    await open('pi');
    select(/Heading/);
    fireEvent.change(field(), { target: { value: 'ab' } });
    field().setSelectionRange(1, 1);
    await menu('Text');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Slug' }));
    await waitFor(() => expect(field().value).toBe('a{{slug}}b'));
    expect(document.activeElement).toBe(field());
    expect(field().selectionStart).toBe(1 + '{{slug}}'.length);
  });

  it('offers a date also as a date token', async () => {
    await open('pi');
    select(/Heading/);
    fireEvent.change(field(), { target: { value: '' } });
    const items = await menu('Text');
    expect(items.map(i => i.textContent)).toContain('Published (as a date)');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Published (as a date)' }));
    await waitFor(() => expect(field().value).toBe('{{publishedAt|date}}'));
  });

  it('is not offered on a setting without tokens, on a read-only page or on an ordinary page', async () => {
    const options = world();
    options.pages![2] = page('pi', { slug: 'post', path: '/blog/[key]', parentId: 'pl', kind: 'item', itemCollection: 'content/articles', document: docOf(list('l3')) });
    await open('pi', options);
    select(/Data list/);
    await screen.findByLabelText('Heading');
    expect(screen.queryByRole('button', { name: 'Insert field into Heading' })).toBeNull();
    unmountSite();
    await open('pi', world(), ['site:read']);
    select(/Heading/);
    await screen.findByLabelText(/^Text\b/);
    expect(screen.queryByRole('button', { name: /Insert field into/ })).toBeNull();
  });

  it('is offered next to the Search title and description of an item page', async () => {
    await open('pi');
    const title = await screen.findByLabelText(/^Search title$/) as HTMLInputElement;
    fireEvent.change(title, { target: { value: 'Read: ' } });
    title.setSelectionRange(6, 6);
    fireEvent.click(screen.getByRole('button', { name: /Insert field into Search title/i }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Title' }));
    await waitFor(() => expect((screen.getByLabelText(/^Search title$/) as HTMLInputElement).value).toBe('Read: {{title}}'));
    expect(screen.getByRole('button', { name: /Insert field into Search description/i })).toBeTruthy();
  });
});

describe('preview with sample rows', () => {
  it('fills a list with the rows of its collection', async () => {
    const { site: server } = await open('pl');
    await waitFor(() => expect(frame().srcdoc).toContain('Hello'));
    expect(calls(server, 'POST', '/data/rows').map(c => (c.body as { collection: string }).collection)).toEqual(['content/articles']);
    expect(calls(server, 'POST', '/data/rows')[0].body).toMatchObject({ limit: 20 });
  });

  it('previews an item page with the first row and switches the row', async () => {
    await open('pi');
    await waitFor(() => expect(frame().srcdoc).toContain('Hello by us'));
    expect(await screen.findByText(/Row 1 of 3/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next sample row' }));
    expect(await screen.findByText(/Row 2 of 3/)).toBeTruthy();
    expect(screen.getByText(/second/)).toBeTruthy();
    await waitFor(() => expect(frame().srcdoc).toContain('Second by us'));
    fireEvent.click(screen.getByRole('button', { name: 'Previous sample row' }));
    await waitFor(() => expect(frame().srcdoc).toContain('Hello by us'));
    expect((screen.getByRole('button', { name: 'Previous sample row' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('loads the rows again on "Refresh data"', async () => {
    const { site: server } = await open('pi');
    await waitFor(() => expect(frame().srcdoc).toContain('Hello by us'));
    expect(calls(server, 'POST', '/data/rows')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh data' }));
    await waitFor(() => expect(calls(server, 'POST', '/data/rows')).toHaveLength(2));
  });

  it('reports a source that is down and leaves the preview to the engine', async () => {
    await open('pi', world({ dataDown: ['content/articles'] }));
    expect(await screen.findByText(/Sample rows could not be loaded: content\/articles/)).toBeTruthy();
    expect(frame().srcdoc).not.toContain('Hello by us');
  });

  it('asks for nothing on a page without data', async () => {
    const { site: server } = await open('p1');
    await screen.findByTestId('preview-frame');
    expect(calls(server, 'POST', '/data/rows')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Refresh data' })).toBeNull();
  });
});
