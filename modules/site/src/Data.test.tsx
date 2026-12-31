// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, json } from '@qodalis/console-kit/testing';
import { pickRowAction, rowOf } from './test/rowMenu';
import { renderSite, unmountSite } from './test/mount';
import { dataset, DEFAULT_COLLECTIONS, form, site } from './test/server';

afterEach(unmountSite);

type Ctx = Awaited<ReturnType<typeof open>>;
const open = (permissions?: string[], options = {}, path = '/s1?tab=data') => renderSite(path, options, permissions);
const puts = (ctx: Ctx) => ctx.site.calls.filter(c => c.method === 'PUT' && c.path.endsWith('/sites/s1'));
const sw = (name: string) => screen.getByRole('switch', { name }) as HTMLButtonElement;
// A function: the fake server changes the site it is given
const withArticles = () => ({ sites: [site('s1', { homePageId: 'p1', dataCollections: ['content/articles'] })] });
const many = Array.from({ length: 25 }, (_, i) => ({ id: `datasets/c${String(i).padStart(2, '0')}`, source: 'datasets', collection: `c${i}`, label: `Coll ${String(i).padStart(2, '0')}`, keyField: null, fields: [] }));

describe('Data tab: collections', () => {
  it('is a tab of the site and lists the offered collections with their key', async () => {
    await open(['site:read']);
    expect(within(screen.getByRole('navigation', { name: 'Site sections' })).getByRole('button', { name: 'Data' }).getAttribute('aria-current')).toBe('page');
    await screen.findByText('Articles');
    const articles = screen.getByRole('listitem', { name: 'Articles' });
    expect(within(articles).getByText('content/articles')).toBeTruthy();
    expect(within(articles).getByText('Key: slug')).toBeTruthy();
    expect(within(articles).getByText('7 fields')).toBeTruthy();
    const people = screen.getByRole('listitem', { name: 'People' });
    expect(within(people).getByText('No key field: no item pages')).toBeTruthy();
  });

  it('allows a collection with its switch, sending the whole new list', async () => {
    const ctx = await open();
    await screen.findByText('Articles');
    expect(sw('Allow Articles').getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw('Allow Articles'));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toMatchObject({ dataCollections: ['content/articles'], revision: expect.any(Number) });
    await waitFor(() => expect(sw('Allow Articles').getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(sw('Allow People'));
    await waitFor(() => expect(puts(ctx)).toHaveLength(2));
    expect(puts(ctx)[1].body).toMatchObject({ dataCollections: ['content/articles', 'datasets/people'], revision: expect.any(Number) });
  });

  it('denies an allowed collection', async () => {
    const ctx = await open(undefined, withArticles());
    await screen.findByText('Articles');
    expect(sw('Allow Articles').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(sw('Allow Articles'));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toMatchObject({ dataCollections: [], revision: expect.any(Number) });
    await waitFor(() => expect(sw('Allow Articles').getAttribute('aria-checked')).toBe('false'));
  });

  it('shows a refused save and keeps the switch as it was', async () => {
    const ctx = await open(undefined, { adminOnlyDataCollections: true });
    await screen.findByText('Articles');
    fireEvent.click(sw('Allow Articles'));
    await waitFor(() => expect(ctx.fake.state.notices.some(n => n.kind === 'error' && n.message.startsWith('Could not save the collections'))).toBe(true));
    expect(sw('Allow Articles').getAttribute('aria-checked')).toBe('false');
  });

  it('is read-only without site:admin: disabled switches, a note and no data sets', async () => {
    await open(['site:read', 'site:edit']);
    await screen.findByText('Articles');
    expect(sw('Allow Articles').disabled).toBe(true);
    expect(sw('Allow People').disabled).toBe(true);
    expect(screen.getByText(/Only an administrator \(site:admin\) can allow or deny collections/)).toBeTruthy();
    expect(screen.queryByText('Data sets')).toBeNull();
    expect(screen.queryByRole('button', { name: 'New data set' })).toBeNull();
  });

  it('always allows a form collection of the site: on, disabled, with a note', async () => {
    await open(undefined, { forms: [form('Contact', { name: 'Contact form', publicFields: ['email'] })] });
    await screen.findByText('Contact form');
    const toggle = sw('Allow Contact form');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(toggle.disabled).toBe(true);
    expect(screen.getByText('A form of this site: always allowed')).toBeTruthy();
  });

  it('lists the fields of a collection on expand, marking the key', async () => {
    await open();
    await screen.findByText('Articles');
    const articles = screen.getByRole('listitem', { name: 'Articles' });
    expect(within(articles).queryByRole('list', { name: 'Fields of Articles' })).toBeNull();
    fireEvent.click(within(articles).getByRole('button', { name: 'Fields Articles' }));
    const fields = within(articles).getByRole('list', { name: 'Fields of Articles' });
    const slug = within(fields).getByText('slug').closest('li') as HTMLElement;
    expect(within(slug).getByText('key')).toBeTruthy();
    expect(within(slug).getByText('Text')).toBeTruthy();
    const title = within(fields).getByText('title').closest('li') as HTMLElement;
    expect(within(title).queryByText('key')).toBeNull();
    expect(within(fields).getByText('Markdown')).toBeTruthy();
    fireEvent.click(within(articles).getByRole('button', { name: 'Hide fields Articles' }));
    expect(within(articles).queryByRole('list', { name: 'Fields of Articles' })).toBeNull();
  });

  it('previews the rows of an allowed collection with a limit of 20', async () => {
    const ctx = await open(undefined, withArticles());
    await screen.findByText('Articles');
    expect((screen.getByRole('button', { name: 'Preview rows of People' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Preview rows of Articles' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Hello')).toBeTruthy();
    expect(within(dialog).getByText('news')).toBeTruthy();
    expect(within(dialog).getByRole('columnheader', { name: 'slug' })).toBeTruthy();
    const post = ctx.site.calls.find(c => c.path.endsWith('/data/rows'));
    expect(post?.body).toEqual({ collection: 'content/articles', limit: 20 });
  });

  it('says so when a collection has no rows', async () => {
    await open(undefined, { ...withArticles(), rows: {} });
    await screen.findByText('Articles');
    fireEvent.click(screen.getByRole('button', { name: 'Preview rows of Articles' }));
    expect(await screen.findByText('This collection has no rows yet.')).toBeTruthy();
  });

  it('explains an unavailable source in friendly words, with a retry', async () => {
    await open(undefined, { ...withArticles(), dataDown: ['content/articles'] });
    await screen.findByText('Articles');
    fireEvent.click(screen.getByRole('button', { name: 'Preview rows of Articles' }));
    expect(await screen.findByText('This source is not available now. Try again in a moment.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('asks to allow the collection first when the server refuses the preview', async () => {
    await open(undefined, {
      ...withArticles(),
      override: (method: string, route: string) => (method === 'POST' && route.endsWith('/data/rows') ? json({ error: 'no', code: 'collection_not_allowed', field: 'collection' }, 400) : undefined),
    });
    await screen.findByText('Articles');
    fireEvent.click(screen.getByRole('button', { name: 'Preview rows of Articles' }));
    expect(await screen.findByText('Allow the collection for this site first.')).toBeTruthy();
  });

  it('lists an allowed collection nothing offers any more at the top, with a switch to remove it', async () => {
    const ctx = await open(undefined, { sites: [site('s1', { homePageId: 'p1', dataCollections: ['content/articles', 'old/stuff'] })] });
    const group = await screen.findByRole('group', { name: 'Not offered by the server any more' });
    expect(within(group).getByText('not offered by the server any more')).toBeTruthy();
    expect(within(group).queryByText('content/articles')).toBeNull();
    fireEvent.click(within(group).getByRole('switch', { name: 'Remove old/stuff' }));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toMatchObject({ dataCollections: ['content/articles'], revision: expect.any(Number) });
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Not offered by the server any more' })).toBeNull());
  });

  it('pages the collections, keeping the page in the URL', async () => {
    const ctx = await open(undefined, { collections: [...DEFAULT_COLLECTIONS, ...many] }, '/s1?tab=data&colsize=20');
    await screen.findByText('Articles');
    expect(ctx.site.calls.some(c => c.path.includes('/data/collections?') && c.path.includes('size=20'))).toBe(true);
    expect(screen.queryByText('Coll 22')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(await screen.findByText('Coll 22')).toBeTruthy();
    expect(ctx.site.calls.some(c => c.path.includes('/data/collections?') && c.path.includes('page=2'))).toBe(true);
  });

  it('shows an empty state when the server offers nothing', async () => {
    await open(undefined, { collections: [] });
    expect(await screen.findByText('The server offers no collections yet.')).toBeTruthy();
  });
});

describe('Data tab: data sets', () => {
  const dialog = () => screen.findByRole('dialog');
  // The first table is the data sets (the collections are a list); the same names are also offered as collections
  const collectionReads = (ctx: { site: { calls: Array<{ method: string; path: string }> } }) => ctx.site.calls.filter(c => c.method === 'GET' && c.path.split('?')[0].endsWith('/data/collections')).length;
  const list = () => within(screen.getAllByRole('table')[0]);
  const field = (name: RegExp | string) => screen.getByLabelText(name) as HTMLInputElement;
  const type = (name: RegExp | string, value: string) => fireEvent.change(field(name), { target: { value } });
  const saveButton = () => screen.getByRole('button', { name: 'Save data set' }) as HTMLButtonElement;
  const writes = (ctx: Ctx, method: string) => ctx.site.calls.filter(c => c.method === method && c.path.includes('/datasets') && !c.path.endsWith('/test'));
  const newDialog = async (options = {}) => {
    const ctx = await open(undefined, options);
    await screen.findByText('Data sets');
    fireEvent.click(await screen.findByRole('button', { name: 'New data set' }));
    await dialog();
    return ctx;
  };

  it('lists the data sets with source, field count and key', async () => {
    await open(undefined, { datasets: [dataset('people', { name: 'Staff', keyField: 'id' }), dataset('other', { name: 'Other' })] });
    await screen.findByText('Data sets');
    const row = (await list().findByText('Staff')).closest('tr') as HTMLElement;
    expect(within(row).getByText('people')).toBeTruthy();
    expect(within(row).getByText('main')).toBeTruthy();
    expect(within(row).getByText('2')).toBeTruthy();
    expect(within(row).getByText('id')).toBeTruthy();
  });

  it('shows an empty state', async () => {
    await open();
    expect(await screen.findByText('No data sets yet.')).toBeTruthy();
  });

  it('pages the data sets', async () => {
    const sets = Array.from({ length: 25 }, (_, i) => dataset(`d${String(i).padStart(2, '0')}`, { name: `Set ${String(i).padStart(2, '0')}` }));
    const ctx = await open(undefined, { datasets: sets }, '/s1?tab=data&dssize=20');
    await screen.findByText('Data sets');
    await list().findByText('Set 00');
    expect(list().queryByText('Set 22')).toBeNull();
    const pagers = screen.getAllByRole('button', { name: /next/i });
    fireEvent.click(pagers[pagers.length - 1]);
    expect(await list().findByText('Set 22')).toBeTruthy();
    expect(ctx.site.calls.some(c => c.path.includes('/datasets?') && c.path.includes('page=2'))).toBe(true);
  });

  it('creates a data set: test, tick public fields, edit label and type, choose the key', async () => {
    const ctx = await newDialog();
    const before = collectionReads(ctx);
    expect(saveButton().disabled).toBe(true);
    type(/^Id/, 'people');
    type(/^Name/, '  People  ');
    await chooseOption(/^Source/, /main/);
    type(/^Query/, 'SELECT id, name FROM people');
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    const table = await screen.findByRole('table', { name: /Test result/ });
    expect(within(table).getByText('Ann')).toBeTruthy();
    // Nothing is public until ticked
    expect(saveButton().disabled).toBe(true);
    expect(await screen.findByText('Tick at least one public field.')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'id' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'name' }));
    expect(saveButton().disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Label of name'), { target: { value: 'Full name' } });
    // The type was guessed from the rows
    expect(within(screen.getByRole('combobox', { name: 'Type of id' })).getByText('Number')).toBeTruthy();
    await chooseOption('Type of name', 'Long text');
    await chooseOption(/^Key field/, 'id');
    fireEvent.click(saveButton());
    await waitFor(() => expect(writes(ctx, 'POST')).toHaveLength(1));
    expect(writes(ctx, 'POST')[0].body).toEqual({
      id: 'people', name: 'People', source: 'main', query: 'SELECT id, name FROM people', keyField: 'id',
      fields: [{ name: 'id', label: 'id', type: 'number' }, { name: 'name', label: 'Full name', type: 'longtext' }],
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await list().findByText('People')).toBeTruthy();
    // The new data set is a collection too: the list above is read again without a reload
    await waitFor(() => expect(collectionReads(ctx)).toBeGreaterThan(before));
  });

  it('keeps Save disabled while the id is invalid or the key is not among the public fields', async () => {
    await newDialog();
    type(/^Id/, 'Bad Id');
    fireEvent.blur(field(/^Id/));
    expect(await screen.findByText(/Use lowercase letters, digits and hyphens/)).toBeTruthy();
    type(/^Id/, 'ok');
    type(/^Name/, 'Ok');
    await chooseOption(/^Source/, /main/);
    type(/^Query/, 'SELECT 1');
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await screen.findByRole('table', { name: /Test result/ });
    fireEvent.click(screen.getByRole('checkbox', { name: 'id' }));
    expect(saveButton().disabled).toBe(false);
    await chooseOption(/^Key field/, 'id');
    expect(saveButton().disabled).toBe(false);
    // Unticking the key column drops the key; the dialog stays valid
    fireEvent.click(screen.getByRole('checkbox', { name: 'id' }));
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'name' }));
    expect(saveButton().disabled).toBe(false);
  });

  it('disables a column whose name is not a valid field name, with the reason', async () => {
    await newDialog({
      override: (method: string, route: string) => (method === 'POST' && route === '/datasets/test' ? json({ columns: ['good', 'bad name'], rows: [{ good: 1, 'bad name': 2 }] }) : undefined),
    });
    type(/^Query/, 'SELECT 1');
    await chooseOption(/^Source/, /main/);
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await screen.findByRole('table', { name: /Test result/ });
    expect((screen.getByRole('checkbox', { name: 'bad name' }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/Not a valid field name/)).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: 'good' }) as HTMLInputElement).disabled).toBe(false);
  });

  it('shows a failed query next to the test result', async () => {
    await newDialog();
    type(/^Query/, 'FAIL it');
    await chooseOption(/^Source/, /main/);
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    expect(await screen.findByText('The query failed: the query failed')).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
  });

  it('sends the test the source and the trimmed query', async () => {
    const ctx = await newDialog();
    type(/^Query/, '  SELECT 1  ');
    expect((screen.getByRole('button', { name: 'Test' }) as HTMLButtonElement).disabled).toBe(true);
    await chooseOption(/^Source/, /main/);
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await screen.findByRole('table', { name: /Test result/ });
    expect(ctx.site.calls.find(c => c.path.endsWith('/datasets/test'))?.body).toEqual({ source: 'main', query: 'SELECT 1' });
  });

  it('explains that there is no data explorer source to use', async () => {
    await newDialog({ explorerSources: [] });
    expect(await screen.findByText('No data explorer source is available to you.')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: /^Source/ })).toBeNull();
  });

  it('reports an id that is taken under the id field', async () => {
    const ctx = await newDialog({ datasets: [dataset('people')] });
    type(/^Id/, 'people');
    type(/^Name/, 'Again');
    await chooseOption(/^Source/, /main/);
    type(/^Query/, 'SELECT 1');
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await screen.findByRole('table', { name: /Test result/ });
    fireEvent.click(screen.getByRole('checkbox', { name: 'id' }));
    fireEvent.click(saveButton());
    expect(await screen.findByText('A data set with this id exists already.')).toBeTruthy();
    expect(field(/^Id/).getAttribute('aria-invalid')).toBe('true');
    expect(writes(ctx, 'POST')).toHaveLength(1);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('maps a server field error under its field', async () => {
    await newDialog({
      override: (method: string, route: string) => (method === 'POST' && route === '/datasets' ? json({ error: 'name is taken here', code: 'invalid', field: 'name' }, 400) : undefined),
    });
    type(/^Id/, 'x');
    type(/^Name/, 'Nope');
    await chooseOption(/^Source/, /main/);
    type(/^Query/, 'SELECT 1');
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await screen.findByRole('table', { name: /Test result/ });
    fireEvent.click(screen.getByRole('checkbox', { name: 'id' }));
    fireEvent.click(saveButton());
    expect(await screen.findByText('name is taken here')).toBeTruthy();
  });

  const fillValid = async () => {
    type(/^Id/, 'x');
    type(/^Name/, 'X');
    await chooseOption(/^Source/, /main/);
    type(/^Query/, 'SELECT 1');
  };

  it('says the source may not be queried when a test is answered 403, next to the source', async () => {
    await newDialog({ forbiddenSources: ['main'] });
    await fillValid();
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    expect(await screen.findByText('You may not query this source.')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: /^Source/ }).getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByRole('table', { name: /Test result/ })).toBeNull();
  });

  it('shows the same message on the source when a save is answered 403, without a toast', async () => {
    const ctx = await newDialog({ override: (method: string, route: string) => (method === 'POST' && route === '/datasets' ? json({ error: 'forbidden', code: 'forbidden' }, 403) : undefined) });
    await fillValid();
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await screen.findByRole('table', { name: /Test result/ });
    fireEvent.click(screen.getByRole('checkbox', { name: 'id' }));
    fireEvent.click(saveButton());
    expect(await screen.findByText('You may not query this source.')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(ctx.fake.state.notices).toHaveLength(0);
  });

  it('refuses an update of a data set on a source the account may not query', async () => {
    await open(undefined, { forbiddenSources: ['main'], datasets: [dataset('people', { name: 'Staff' })] });
    await screen.findByText('Data sets');
    await list().findByText('Staff');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Staff' }));
    await dialog();
    type(/^Name/, 'Team');
    fireEvent.click(saveButton());
    expect(await screen.findByText('You may not query this source.')).toBeTruthy();
  });

  it('keeps Save disabled while the id is longer than 32 characters', async () => {
    await newDialog();
    type(/^Id/, 'a'.repeat(33));
    fireEvent.blur(field(/^Id/));
    expect(await screen.findByText(/up to 32/)).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
    type(/^Id/, 'a'.repeat(32));
    expect(screen.queryByText(/Use lowercase letters, digits and hyphens, starting/)).toBeNull();
  });

  it('allows one closing semicolon but refuses more than one statement', async () => {
    const ctx = await newDialog();
    type(/^Id/, 'x');
    type(/^Name/, 'X');
    await chooseOption(/^Source/, /main/);
    type(/^Query/, 'SELECT 1; SELECT 2');
    fireEvent.blur(field(/^Query/));
    expect(await screen.findByText('Use one statement: a semicolon is allowed only at the very end.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Test' }) as HTMLButtonElement).disabled).toBe(true);
    expect(saveButton().disabled).toBe(true);
    type(/^Query/, 'SELECT 1 ;  ');
    expect(screen.queryByText(/Use one statement/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await screen.findByRole('table', { name: /Test result/ });
    fireEvent.click(screen.getByRole('checkbox', { name: 'id' }));
    expect(saveButton().disabled).toBe(false);
    fireEvent.click(saveButton());
    await waitFor(() => expect(writes(ctx, 'POST')).toHaveLength(1));
  });

  it('replaces the section with an explanation when the data explorer is missing', async () => {
    await open(undefined, { explorer: false });
    expect(await screen.findByText('Data sets need the data explorer plugin on the server.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New data set' })).toBeNull();
    expect(screen.queryByText('Could not load the data sets')).toBeNull();
    // The collections still work
    expect(screen.getByText('Articles')).toBeTruthy();
  });

  it('shows the same explanation when a save is answered with no_data_explorer', async () => {
    await newDialog({
      override: (method: string, route: string) => (method === 'POST' && route === '/datasets' ? json({ error: 'gone', code: 'no_data_explorer' }, 409) : undefined),
    });
    type(/^Id/, 'x');
    type(/^Name/, 'X');
    await chooseOption(/^Source/, /main/);
    type(/^Query/, 'SELECT 1');
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await screen.findByRole('table', { name: /Test result/ });
    fireEvent.click(screen.getByRole('checkbox', { name: 'id' }));
    fireEvent.click(saveButton());
    expect(await screen.findByText('Data sets need the data explorer plugin on the server.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('edits a data set: the id is fixed and the stored fields are loaded', async () => {
    const ctx = await open(undefined, { datasets: [dataset('people', { name: 'Staff', keyField: 'id', query: 'SELECT id, name FROM people' })] });
    await screen.findByText('Data sets');
    await list().findByText('Staff');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Staff' }));
    await dialog();
    expect(field(/^Id/).disabled).toBe(true);
    expect(field(/^Id/).value).toBe('people');
    expect(field(/^Query/).value).toBe('SELECT id, name FROM people');
    expect((screen.getByRole('checkbox', { name: 'id' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'name' }) as HTMLInputElement).checked).toBe(true);
    expect(saveButton().disabled).toBe(false);
    type(/^Name/, 'Team');
    fireEvent.click(screen.getByRole('checkbox', { name: 'name' }));
    fireEvent.click(saveButton());
    await waitFor(() => expect(writes(ctx, 'PUT')).toHaveLength(1));
    expect(writes(ctx, 'PUT')[0].path).toContain('/datasets/people');
    expect(writes(ctx, 'PUT')[0].body).toEqual({ name: 'Team', source: 'main', query: 'SELECT id, name FROM people', keyField: 'id', fields: [{ name: 'id', label: 'id', type: 'number' }] });
    expect(await list().findByText('Team')).toBeTruthy();
  });

  it('deletes a data set after a confirmation that warns about the sites using it', async () => {
    const ctx = await open(undefined, { datasets: [dataset('people', { name: 'Staff' })] });
    await screen.findByText('Data sets');
    await list().findByText('Staff');
    const before = collectionReads(ctx);
    await pickRowAction(rowOf('Staff'), 'Delete');
    const confirm = await dialog();
    expect(confirm.textContent).toContain('Sites that use this data set will show it as unavailable.');
    expect(writes(ctx, 'DELETE')).toHaveLength(0);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(writes(ctx, 'DELETE')).toHaveLength(1));
    expect(writes(ctx, 'DELETE')[0].path).toContain('/datasets/people');
    await waitFor(() => expect(list().queryByText('Staff')).toBeNull());
    await waitFor(() => expect(collectionReads(ctx)).toBeGreaterThan(before));
  });
});

describe('allowed collections: the list is the site’s, not a copy', () => {
  it('sends the revision it is based on, and after another admin changed the list nothing is saved: the site is read again and the person is told', async () => {
    const ctx = await open(undefined, withArticles());
    await screen.findByText('Articles');
    // another admin (or a command) changes the site, and withdraws nothing here but moves the revision on
    const stored = ctx.site.state.sites.find(s => s.id === 's1')!;
    stored.revision = 9;
    stored.dataCollections = [];
    const reads = () => ctx.site.calls.filter(c => c.method === 'GET' && /\/sites\/s1$/.test(c.path)).length;
    const before = reads();
    fireEvent.click(sw('Allow People'));
    await waitFor(() => expect(ctx.fake.state.notices.map(n => n.message)).toContain('The allowed collections changed meanwhile, so nothing was saved. The list now shows what is allowed; try again.'));
    expect(puts(ctx)).toHaveLength(1);
    expect((puts(ctx)[0].body as { revision: number }).revision).toBe(1);
    expect(stored.dataCollections).toEqual([]);
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
    await waitFor(() => expect(sw('Allow Articles').getAttribute('aria-checked')).toBe('false'));
  });
});
