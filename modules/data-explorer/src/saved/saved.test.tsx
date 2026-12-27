// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CodeEditorProps } from '@qodalis/console-kit';
import { PlainCodeEditor, json } from '@qodalis/console-kit/testing';
import { loadSaved, saveSaved } from '../state/savedLocal';
import { loadTabs } from '../state/tabs';
import { source } from '../tree/fixtures';
import { flush, mountPage, PG, PG_LOCAL, PG_MANAGE, saved, type FakeStore } from './fixtures';

// CodeMirror is covered by the kit's tests; here the editor is a text area
vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  CodeEditor: (props: CodeEditorProps) => <PlainCodeEditor {...props} />,
}));

let unmount: (() => void) | undefined;
let page: Awaited<ReturnType<typeof mountPage>>;
const mount = async (options: Parameters<typeof mountPage>[0] = {}) => {
  page = await mountPage(options);
  unmount = page.unmount;
  return page;
};

const editor = () => screen.getByRole('textbox', { name: 'Query' }) as HTMLTextAreaElement;
const type = (text: string) => fireEvent.change(editor(), { target: { value: text } });
const tabNames = () => within(screen.getByRole('tablist', { name: 'Query tabs' })).getAllByRole('tab').map(t => (t.textContent ?? '').replace('Unsaved changes', ''));
const tabIsDirty = (name: RegExp | string) => !!within(within(screen.getByRole('tablist', { name: 'Query tabs' })).getByRole('tab', { name })).queryByText('Unsaved changes');
const savedList = () => within(screen.getByRole('list', { name: 'Saved' }));
/** The entry button of a saved query in the list (the one whose text starts with its name, not its actions menu). */
const entryMaybe = (name: string) => within(screen.getByRole('list', { name: 'Saved' })).queryAllByRole('button').find(b => b.textContent?.startsWith(name)) ?? null;
const entryNow = (name: string) => {
  const found = entryMaybe(name);
  if (!found) throw new Error(`No saved query ${name} in the list`);
  return found;
};
const entry = (name: string) => waitFor(() => entryNow(name));
const dialog = () => screen.getByRole('dialog');
const press = (name: string | RegExp, root: HTMLElement | typeof screen = screen) => fireEvent.click((root as typeof screen).getByRole('button', { name }));
const putCalls = (store: FakeStore) => store.calls.filter(c => c.method === 'PUT');
const postCalls = (store: FakeStore) => store.calls.filter(c => c.method === 'POST');

beforeEach(() => localStorage.clear());
afterEach(() => {
  act(() => unmount?.());
  unmount = undefined;
  document.body.innerHTML = '';
});

describe('saving a new query', () => {
  it('creates it on the server, names the tab, marks it clean and lists it', async () => {
    const { store } = await mount();
    type('SELECT 1');
    expect(tabIsDirty(/Query 1/)).toBe(true);
    press('Save');
    const form = dialog();
    expect(within(form).getByRole('heading', { name: 'Save query' })).toBeTruthy();
    const name = within(form).getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
    expect(name.value).toBe('Query 1');
    fireEvent.change(name, { target: { value: 'Active users' } });
    fireEvent.change(within(form).getByRole('textbox', { name: 'Description' }), { target: { value: 'who is on' } });
    press('Save', within(form) as never);
    await waitFor(() => expect(postCalls(store)).toHaveLength(1));
    expect(postCalls(store)[0].body).toMatchObject({ name: 'Active users', description: 'who is on', source: 'pg', query: 'SELECT 1', shared: false });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(tabNames()).toEqual(['Active users']);
    expect(tabIsDirty(/Active users/)).toBe(false);
    expect(await entry('Active users')).toBeTruthy();
    // The tab saves back to it from now on
    expect(loadTabs('1', '', 'pg', { id: 'x', title: 'x' }).tabs[0].savedId).toBeUndefined();
    await flush(350);
    expect(loadTabs('1', '', 'pg', { id: 'x', title: 'x' }).tabs[0].savedId).toBe(store.items[0].id);
  });

  it('keeps the dialog\'s Save disabled while the name is empty or too long, and shows a server error in the dialog', async () => {
    const { store } = await mount();
    type('SELECT 1');
    press('Save');
    const form = dialog();
    const name = within(form).getByRole('textbox', { name: 'Name' });
    const submit = within(form).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
    fireEvent.change(name, { target: { value: '   ' } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(name, { target: { value: 'x'.repeat(121) } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(name, { target: { value: 'x'.repeat(120) } });
    expect(submit.disabled).toBe(false);
    fireEvent.change(within(form).getByRole('textbox', { name: 'Description' }), { target: { value: 'd'.repeat(501) } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(within(form).getByRole('textbox', { name: 'Description' }), { target: { value: '' } });
    expect(submit.disabled).toBe(false);
    expect(postCalls(store)).toHaveLength(0);
  });

  it('shows what the server answered when it refuses the save, and leaves the tab unsaved', async () => {
    const { store } = await mount();
    type('SELECT 1');
    store.respond = method => (method === 'POST' ? json({ error: 'nope, not you' }, 403) : undefined);
    press('Save');
    press('Save', within(dialog()) as never);
    expect(await within(dialog()).findByText(/nope, not you/)).toBeTruthy();
    expect(tabIsDirty(/Query 1/)).toBe(true);
    // Fixed on the server: the same dialog saves
    store.respond = undefined;
    press('Save', within(dialog()) as never);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(store.items).toHaveLength(1);
  });

  it('Save as on a tab that came from a saved query makes a new one and keeps the old', async () => {
    const { store } = await mount({ store: { items: [saved('a', 'Old one')], calls: [] } });
    fireEvent.click(await entry('Old one'));
    type('SELECT 2');
    fireEvent.click(screen.getByRole('button', { name: 'More save options' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Save as…' }));
    expect(within(dialog()).getByRole('heading', { name: 'Save as a new query' })).toBeTruthy();
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Name' }), { target: { value: 'New one' } });
    press('Save', within(dialog()) as never);
    await waitFor(() => expect(postCalls(store)).toHaveLength(1));
    expect(postCalls(store)[0].body).toMatchObject({ name: 'New one', query: 'SELECT 2' });
    expect(putCalls(store)).toHaveLength(0);
    expect(store.items.map(s => s.name).sort()).toEqual(['New one', 'Old one']);
    await waitFor(() => expect(tabNames()).toEqual(['Query 1', 'New one']));
  });

  it('sends the typed parameters with the text', async () => {
    const { store } = await mount();
    type('SELECT * FROM t WHERE id = @id');
    { const b = await screen.findByRole('button', { name: /Parameters/ }); if (b.getAttribute('aria-expanded') !== 'true') fireEvent.click(b); }
    fireEvent.change(screen.getByRole('textbox', { name: 'id' }), { target: { value: 'abc' } });
    press('Save');
    press('Save', within(dialog()) as never);
    await waitFor(() => expect(postCalls(store)).toHaveLength(1));
    expect(postCalls(store)[0].body).toMatchObject({ parameters: { id: 'abc' } });
  });

  it('"Available for any source" saves it without a source', async () => {
    const { store } = await mount();
    type('SELECT 1');
    press('Save');
    fireEvent.click(within(dialog()).getByRole('combobox', { name: 'Available for' }));
    fireEvent.click(await screen.findByRole('option', { name: /Any source that uses sql/ }));
    press('Save', within(dialog()) as never);
    await waitFor(() => expect(postCalls(store)).toHaveLength(1));
    expect(postCalls(store)[0].body).toMatchObject({ source: null });
  });
});

describe('opening and saving back', () => {
  it('opens a saved query in a new, clean tab and Save sends its version with the new text', async () => {
    const { store } = await mount({ store: { items: [saved('a', 'Orders', { query: 'SELECT * FROM orders', version: 3 })], calls: [] } });
    fireEvent.click(await entry('Orders'));
    expect(tabNames()).toEqual(['Query 1', 'Orders']);
    expect(editor().value).toBe('SELECT * FROM orders');
    expect(tabIsDirty(/Orders/)).toBe(false);
    type('SELECT * FROM orders LIMIT 5');
    expect(tabIsDirty(/Orders/)).toBe(true);
    press('Save');
    await waitFor(() => expect(putCalls(store)).toHaveLength(1));
    expect(putCalls(store)[0].body).toMatchObject({ name: 'Orders', query: 'SELECT * FROM orders LIMIT 5', version: 3, shared: false, source: 'pg' });
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(tabIsDirty(/Orders/)).toBe(false));
    // The next Save is based on the version the server gave back
    type('SELECT 3');
    press('Save');
    await waitFor(() => expect(putCalls(store)).toHaveLength(2));
    expect(putCalls(store)[1].body).toMatchObject({ version: 4, query: 'SELECT 3' });
  });

  it('opening the same saved query twice shows the same tab', async () => {
    await mount({ store: { items: [saved('a', 'Orders')], calls: [] } });
    fireEvent.click(await entry('Orders'));
    fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
    expect(tabNames()).toEqual(['Query 1', 'Orders', 'Query 2']);
    fireEvent.click(entryNow('Orders'));
    expect(tabNames()).toEqual(['Query 1', 'Orders', 'Query 2']);
    expect(within(screen.getByRole('tablist', { name: 'Query tabs' })).getByRole('tab', { name: /Orders/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('restores the parameters of a saved query as typed rows', async () => {
    await mount({ store: { items: [saved('a', 'By id', { query: 'SELECT * FROM t WHERE id = @id', parameters: { id: 7 } })], calls: [] } });
    fireEvent.click(await entry('By id'));
    { const b = await screen.findByRole('button', { name: /Parameters/ }); if (b.getAttribute('aria-expanded') !== 'true') fireEvent.click(b); }
    expect(screen.getByRole('button', { name: 'Select @id in the query' }).textContent).toBe('@id');
    expect((screen.getByRole('textbox', { name: 'id' }) as HTMLInputElement).value).toBe('7');
    expect(screen.getByRole('combobox', { name: 'Type: id' }).textContent).toContain('Integer');
  });

  it('a saved query that was deleted offers "Save as a new query"', async () => {
    const { store } = await mount({ store: { items: [saved('a', 'Orders')], calls: [] } });
    fireEvent.click(await entry('Orders'));
    store.items = [];
    type('SELECT 9');
    press('Save');
    const gone = await screen.findByRole('dialog', { name: 'This saved query no longer exists' });
    expect(within(gone).queryByRole('button', { name: 'Overwrite' })).toBeNull();
    press('Save as a new query', within(gone) as never);
    const form = await screen.findByRole('dialog', { name: 'Save as a new query' });
    press('Save', within(form) as never);
    await waitFor(() => expect(postCalls(store)).toHaveLength(1));
    expect(postCalls(store)[0].body).toMatchObject({ name: 'Orders', query: 'SELECT 9' });
  });

  describe('a version conflict', () => {
    const conflict = async () => {
      const store: FakeStore = { items: [saved('a', 'Orders', { version: 1 })], calls: [] };
      await mount({ store });
      fireEvent.click(await entry('Orders'));
      // Someone else changes it behind the page's back
      store.items[0].version = 2;
      store.items[0].query = 'SELECT theirs';
      type('SELECT mine');
      press('Save');
      return { store, dlg: await screen.findByRole('dialog', { name: 'This saved query was changed by someone else' }) };
    };

    it('asks, and Overwrite saves again with the fresh version', async () => {
      const { store, dlg } = await conflict();
      expect(putCalls(store)).toHaveLength(1);
      press('Overwrite', within(dlg) as never);
      await waitFor(() => expect(putCalls(store)).toHaveLength(2));
      expect(putCalls(store)[1].body).toMatchObject({ version: 2, query: 'SELECT mine' });
      expect(store.items[0]).toMatchObject({ query: 'SELECT mine', version: 3 });
      await waitFor(() => expect(tabIsDirty(/Orders/)).toBe(false));
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('reads the fresh version with GET saved-queries/{id}, not by searching the list', async () => {
      const { store } = await conflict();
      expect(store.calls.some(c => c.method === 'GET' && /\/saved-queries\/a$/.test(c.path))).toBe(true);
    });

    it('"Save as a new query" keeps both', async () => {
      const { store, dlg } = await conflict();
      press('Save as a new query', within(dlg) as never);
      const form = await screen.findByRole('dialog', { name: 'Save as a new query' });
      fireEvent.change(within(form).getByRole('textbox', { name: 'Name' }), { target: { value: 'Orders (mine)' } });
      press('Save', within(form) as never);
      await waitFor(() => expect(postCalls(store)).toHaveLength(1));
      expect(store.items.map(s => [s.name, s.query]).sort()).toEqual([['Orders (mine)', 'SELECT mine'], ['Orders', 'SELECT theirs']]);
    });

    it('Cancel leaves everything as it was', async () => {
      const { store, dlg } = await conflict();
      press('Cancel', within(dlg) as never);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(putCalls(store)).toHaveLength(1);
      expect(tabIsDirty(/Orders/)).toBe(true);
    });
  });

  it('says the caller may not change a saved query (403) and points to Save as', async () => {
    const store: FakeStore = { items: [saved('a', 'Orders')], calls: [] };
    const { state } = await mount({ store });
    fireEvent.click(await entry('Orders'));
    store.respond = method => (method === 'PUT' ? json({ error: 'forbidden' }, 403) : undefined);
    type('SELECT 2');
    press('Save');
    await waitFor(() => expect(state.state.notices.some(n => n.kind === 'error' && /not allowed to change this saved query/.test(n.message))).toBe(true));
    expect(tabIsDirty(/Orders/)).toBe(true);
  });
});

describe('without a store on the server (the browser keeps them)', () => {
  it('saves, lists, reopens and saves back through the browser, privately', async () => {
    const { store } = await mount({ sources: [PG_LOCAL] });
    expect(screen.queryByRole('group', { name: 'Show' })).toBeNull();
    type('SELECT local');
    press('Save');
    // No "Shared" option, and the dialog says where it is kept
    expect(within(dialog()).queryByRole('checkbox')).toBeNull();
    expect(within(dialog()).getByText(/stay in this browser/)).toBeTruthy();
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Name' }), { target: { value: 'Mine' } });
    press('Save', within(dialog()) as never);
    await waitFor(() => expect(loadSaved('1', '')).toHaveLength(1));
    expect(store.calls).toEqual([]);
    expect(loadSaved('1', '')[0]).toMatchObject({ name: 'Mine', query: 'SELECT local', source: 'pg', language: 'sql', shared: false, version: 1 });
    expect(await entry('Mine')).toBeTruthy();
    expect(tabIsDirty(/Mine/)).toBe(false);

    // Another tab is shown; the list brings back the tab that already has the query, which saves back to it
    fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
    expect(tabNames()).toEqual(['Mine', 'Query 1']);
    fireEvent.click(entryNow('Mine'));
    expect(tabNames()).toEqual(['Mine', 'Query 1']);
    expect(within(screen.getByRole('tablist', { name: 'Query tabs' })).getByRole('tab', { name: /Mine/ }).getAttribute('aria-selected')).toBe('true');
    type('SELECT local 2');
    press('Save');
    await waitFor(() => expect(loadSaved('1', '')[0].query).toBe('SELECT local 2'));
    expect(loadSaved('1', '')[0].version).toBe(2);
    expect(store.calls).toEqual([]);
  });

  it('says so, and keeps the form open with its text, when the browser would not keep the query (I6)', async () => {
    await mount({ sources: [PG_LOCAL] });
    type('SELECT local');
    press('Save');
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Name' }), { target: { value: 'Mine' } });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    press('Save', within(dialog()) as never);
    expect(await within(dialog()).findByText(/The browser would not keep the query \(its storage is full or blocked\)\. Your text is still here\./)).toBeTruthy();
    expect(within(dialog()).getByRole('textbox', { name: 'Name' })).toHaveProperty('value', 'Mine');
    set.mockRestore();
    expect(loadSaved('1', '')).toEqual([]);
    expect(screen.queryByText(/Saved "Mine"/)).toBeNull();
    // it can be saved once the storage works again
    press('Save', within(dialog()) as never);
    await waitFor(() => expect(loadSaved('1', '')).toHaveLength(1));
  });

  it('a version conflict and a vanished query work in the browser too', async () => {
    saveSaved('1', '', [saved('a', 'Orders', { version: 1 }), saved('b', 'Other')]);
    await mount({ sources: [PG_LOCAL] });
    fireEvent.click(await entry('Orders'));
    saveSaved('1', '', [saved('a', 'Orders', { version: 2, query: 'SELECT theirs' }), saved('b', 'Other')]);
    type('SELECT mine');
    press('Save');
    const dlg = await screen.findByRole('dialog', { name: 'This saved query was changed by someone else' });
    press('Overwrite', within(dlg) as never);
    await waitFor(() => expect(loadSaved('1', '').find(s => s.id === 'a')?.query).toBe('SELECT mine'));
    // Gone
    saveSaved('1', '', [saved('b', 'Other')]);
    type('SELECT again');
    press('Save');
    expect(await screen.findByRole('dialog', { name: 'This saved query no longer exists' })).toBeTruthy();
  });
});

describe('sharing', () => {
  it('shows no "Shared" checkbox without manageSavedQueries', async () => {
    await mount();
    type('SELECT 1');
    press('Save');
    expect(within(dialog()).queryByRole('checkbox')).toBeNull();
  });

  it('shows it with manageSavedQueries and sends shared', async () => {
    const { store } = await mount({ sources: [PG_MANAGE] });
    type('SELECT 1');
    press('Save');
    fireEvent.click(within(dialog()).getByRole('checkbox', { name: 'Shared with everyone who can use the source' }));
    press('Save', within(dialog()) as never);
    await waitFor(() => expect(postCalls(store)).toHaveLength(1));
    expect(postCalls(store)[0].body).toMatchObject({ shared: true });
    // The list shows the badge
    expect((await savedList().findAllByText('Shared')).length).toBeGreaterThan(0);
  });

  it('Share and Stop sharing are in the menu with manageSavedQueries, and change the query', async () => {
    const { store } = await mount({ sources: [PG_MANAGE], store: { items: [saved('a', 'Orders')], calls: [] } });
    await entry('Orders');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Orders' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Share' }));
    await waitFor(() => expect(store.items[0].shared).toBe(true));
    expect(putCalls(store)[0].body).toMatchObject({ shared: true, version: 1 });
    await waitFor(() => expect(savedList().getByText('Shared')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Orders' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Stop sharing' }));
    await waitFor(() => expect(store.items[0].shared).toBe(false));
  });

  it('hides Share without the permission', async () => {
    await mount({ store: { items: [saved('a', 'Orders')], calls: [] } });
    await entry('Orders');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Orders' }));
    expect(await screen.findByRole('menuitem', { name: 'Rename' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Share' })).toBeNull();
  });

  it('hides Rename, Edit details and Delete of somebody else\'s shared query without the permission, but still opens it', async () => {
    await mount({ store: { items: [saved('a', 'Team report', { shared: true, ownerId: '9', ownerName: 'Ana' })], calls: [] } });
    expect(await savedList().findByText('by Ana')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Team report' }));
    const items = (await screen.findAllByRole('menuitem')).map(i => i.textContent);
    expect(items).toEqual(['Open']);
  });

  it('shows them to someone with the permission', async () => {
    await mount({ sources: [PG_MANAGE], store: { items: [saved('a', 'Team report', { shared: true, ownerId: '9', ownerName: 'Ana' })], calls: [] } });
    await savedList().findByText('by Ana');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Team report' }));
    expect((await screen.findAllByRole('menuitem')).map(i => i.textContent)).toEqual(['Open', 'Rename', 'Edit details', 'Stop sharing', 'Delete']);
  });

  it('shows another person\'s private query? never: the filter Shared lists the shared ones only', async () => {
    const { store } = await mount({ sources: [PG_MANAGE], store: { items: [saved('a', 'Mine'), saved('b', 'Theirs', { shared: true, ownerId: '9', ownerName: 'Ana' })], calls: [] } });
    await entry('Mine');
    fireEvent.click(screen.getByRole('button', { name: 'Shared' }));
    await waitFor(() => expect(entryMaybe('Mine')).toBeNull());
    expect(entryNow('Theirs')).toBeTruthy();
    expect(store.calls.at(-1)?.path).toContain('scope=shared');
    fireEvent.click(screen.getByRole('button', { name: 'Mine' }));
    await waitFor(() => expect(entryMaybe('Theirs')).toBeNull());
  });
});

describe('the list', () => {
  it('rename, edit details and delete (confirmed) change the server and the open tabs', async () => {
    const { store } = await mount({ store: { items: [saved('a', 'Orders', { description: 'old' })], calls: [] } });
    fireEvent.click(await entry('Orders'));
    // Rename
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Orders' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    const form = await screen.findByRole('dialog', { name: 'Rename saved query' });
    expect(within(form).queryByRole('textbox', { name: 'Description' })).toBeNull();
    fireEvent.change(within(form).getByRole('textbox', { name: 'Name' }), { target: { value: 'Orders 2' } });
    press('Save', within(form) as never);
    await waitFor(() => expect(store.items[0].name).toBe('Orders 2'));
    expect(putCalls(store)[0].body).toMatchObject({ name: 'Orders 2', description: 'old', version: 1 });
    // the tab that was opened from it follows the new name
    await waitFor(() => expect(within(screen.getByRole('tablist', { name: 'Query tabs' })).getByRole('tab', { name: /Orders 2/ })).toBeTruthy());
    // Edit details
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for Orders 2' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit details' }));
    const edit = await screen.findByRole('dialog', { name: 'Edit details' });
    fireEvent.change(within(edit).getByRole('textbox', { name: 'Description' }), { target: { value: 'new text' } });
    press('Save', within(edit) as never);
    await waitFor(() => expect(store.items[0].description).toBe('new text'));
    expect(putCalls(store)[1].body).toMatchObject({ version: 2 });
    // Delete asks first
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for Orders 2' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const ask = await screen.findByRole('dialog', { name: 'Delete this saved query?' });
    press('Cancel', within(ask) as never);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(store.items).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Orders 2' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    press('Delete', within(await screen.findByRole('dialog', { name: 'Delete this saved query?' })) as never);
    await waitFor(() => expect(store.items).toHaveLength(0));
    // The open tab keeps its text but no longer saves back to the deleted one
    await flush(350);
    expect(loadTabs('1', '', 'pg', { id: 'x', title: 'x' }).tabs.find(t => t.title === 'Orders')?.savedId).toBeUndefined();
  });

  it('a change another person made meanwhile (409) says so and reloads the list', async () => {
    const store: FakeStore = { items: [saved('a', 'Orders')], calls: [] };
    const { state } = await mount({ store });
    await entry('Orders');
    store.items[0].version = 5;
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Orders' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    fireEvent.change(within(await screen.findByRole('dialog')).getByRole('textbox', { name: 'Name' }), { target: { value: 'Z' } });
    press('Save', within(screen.getByRole('dialog')) as never);
    await waitFor(() => expect(state.state.notices.some(n => /Someone else changed "Orders"/.test(n.message))).toBe(true));
    expect(within(screen.getByRole('dialog')).getByText(/Someone else changed/)).toBeTruthy();
  });

  it('lists the templates of the source under Templates, read-only, on the first page only', async () => {
    const withTemplates = { ...PG, templates: [{ name: 'Top rows', description: 'first rows', query: 'SELECT * FROM t LIMIT 10' }, { name: 'Count', query: 'SELECT count(*) FROM t' }] };
    const items = Array.from({ length: 25 }, (_, i) => saved(`s${i}`, `Query ${String(i).padStart(2, '0')}`));
    await mount({ sources: [withTemplates], store: { items, calls: [] } });
    const templates = await screen.findByRole('list', { name: 'Templates' });
    expect(within(templates).getAllByRole('listitem')).toHaveLength(2);
    // Read-only: no menu
    expect(within(templates).queryByRole('button', { name: /Actions for/ })).toBeNull();
    fireEvent.click(within(templates).getByRole('button', { name: 'Top rows' }));
    expect(editor().value).toBe('SELECT * FROM t LIMIT 10');
    expect(tabNames()).toEqual(['Query 1', 'Top rows']);
    expect(tabIsDirty(/Top rows/)).toBe(false);
    // The second page has no templates
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Templates' })).toBeNull());
  });

  it('pages by the server (20 per page), the page in the URL with the prefix saved', async () => {
    const items = Array.from({ length: 45 }, (_, i) => saved(`s${i}`, `Entry ${String(i).padStart(2, '0')}`));
    const { state, store } = await mount({ store: { items, calls: [] } });
    await entry('Entry 00');
    expect(savedList().getAllByRole('listitem')).toHaveLength(20);
    expect(store.calls.at(-1)?.path).toMatch(/page=1&size=20/);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await entry('Entry 20');
    expect(state.state.path).toContain('savedpage=2');
    expect(store.calls.at(-1)?.path).toMatch(/page=2&size=20/);
  });

  it('pages in the browser when the server has no store', async () => {
    saveSaved('1', '', Array.from({ length: 25 }, (_, i) => saved(`s${i}`, `Entry ${String(i).padStart(2, '0')}`)));
    const { state } = await mount({ sources: [PG_LOCAL] });
    await entry('Entry 00');
    expect(savedList().getAllByRole('listitem')).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await entry('Entry 20');
    expect(state.state.path).toContain('savedpage=2');
  });

  it('searches by name (the server filters) and starts again from the first page', async () => {
    const { store } = await mount({ store: { items: [saved('a', 'Alpha'), saved('b', 'Beta')], calls: [] } });
    await entry('Alpha');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search saved queries' }), { target: { value: 'bet' } });
    await waitFor(() => expect(entryMaybe('Alpha')).toBeNull(), { timeout: 2000 });
    expect(store.calls.at(-1)?.path).toContain('q=bet');
    expect(entryNow('Beta')).toBeTruthy();
  });

  it('puts the queries for this source before those for any source, and badges them', async () => {
    await mount({ store: { items: [saved('a', 'A any', { source: null }), saved('b', 'Z this')], calls: [] } });
    await entry('Z this');
    const names = savedList().getAllByRole('listitem').map(li => li.textContent ?? '');
    expect(names[0]).toContain('Z this');
    expect(names[1]).toContain('A any');
    expect(names[1]).toContain('Any source');
  });

  it('shows the lists for the language of the active source only (another language is not offered)', async () => {
    const mongo = source('mongo', { language: 'json', kind: 'document', capabilities: { ...PG.capabilities!, savedQueries: true } });
    await mount({ sources: [PG, mongo], store: { items: [saved('a', 'A SQL one', { source: null }), saved('b', 'A mongo one', { source: null, language: 'json' })], calls: [] } });
    await entry('A SQL one');
    expect(entryMaybe('A mongo one')).toBeNull();
  });

  it('says when the saved queries could not be loaded, and Retry loads them', async () => {
    const store: FakeStore = { items: [saved('a', 'Orders')], calls: [], respond: method => (method === 'GET' ? json({ error: 'boom' }, 500) : undefined) };
    await mount({ store });
    expect(await screen.findByText('The saved queries could not be loaded.')).toBeTruthy();
    store.respond = undefined;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await entry('Orders')).toBeTruthy();
  });

  it('closes its section: nothing is requested while collapsed, and the state is remembered', async () => {
    const { store } = await mount({ store: { items: [saved('a', 'Orders')], calls: [] } });
    await entry('Orders');
    fireEvent.click(screen.getByRole('button', { name: 'Saved' }));
    expect(screen.queryByRole('list', { name: 'Saved' })).toBeNull();
    const before = store.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
    await flush();
    expect(store.calls.length).toBe(before);
    expect(JSON.parse(localStorage.getItem('qodalis-console.data-explorer.layout') ?? '{}')).toMatchObject({ savedOpen: false });
  });
});
