// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import type { MenuItem } from './api';
import { pickRowAction, rowMenuItem, rowOf } from './test/rowMenu';
import { renderSite, unmountSite } from './test/mount';
import { menu, site } from './test/server';

afterEach(unmountSite);

type Ctx = Awaited<ReturnType<typeof open>>;
const open = (permissions?: string[], options = {}, path = '/s1?tab=menus') => renderSite(path, options, permissions);
const editor = (permissions?: string[], options = {}, id = 'mn1') => open(permissions, options, `/s1?tab=menus&menu=${id}`);
const saves = (ctx: Ctx) => ctx.site.calls.filter(c => c.method === 'PUT' && c.path.includes('/menus/'));
const items = (ctx: Ctx) => ctx.site.state.menus[0].items;
const link = (url: string) => ({ type: 'url' as const, url });
const sub = (label: string, extra: Partial<MenuItem> = {}): MenuItem => ({ label, link: link(`/${label.toLowerCase()}`), ...extra });
const labelInputs = () => screen.getAllByRole('textbox', { name: 'Label' }) as HTMLInputElement[];
const labels = () => labelInputs().map(i => i.value);
const save = () => screen.getByRole('button', { name: 'Save menu' }) as HTMLButtonElement;
const groups = () => screen.getAllByRole('group', { name: /^Link of/ });

async function setLink(group: HTMLElement, url: string) {
  fireEvent.click(within(group).getByRole('combobox', { name: 'Type' }));
  fireEvent.click(await screen.findByRole('option', { name: 'Address' }));
  fireEvent.change(await within(group).findByRole('textbox', { name: 'Address' }), { target: { value: url } });
}

describe('Menu list', () => {
  it('lists the menus with their item count and the header and footer badges', async () => {
    await open(undefined, {
      sites: [site('s1', { headerMenuId: 'mn1', footerMenuId: 'mn1', homePageId: 'p1' })],
      menus: [menu('mn1', { name: 'Main', items: [sub('A', { children: [sub('B'), sub('C')] }), sub('D')] }), menu('mn2', { name: 'Side', items: [] })],
    });
    const row = (await screen.findByText('Main')).closest('tr') as HTMLElement;
    expect(within(row).getByText('4 items')).toBeTruthy();
    expect(within(row).getByText('Header')).toBeTruthy();
    expect(within(row).getByText('Footer')).toBeTruthy();
    const other = screen.getByText('Side').closest('tr') as HTMLElement;
    expect(within(other).getByText('0 items')).toBeTruthy();
    expect(within(other).queryByText('Header')).toBeNull();
  });

  it('explains what menus are when there are none', async () => {
    await open(undefined, { menus: [] });
    expect(await screen.findByText('No menus yet')).toBeTruthy();
  });

  it('creates a menu with a name (Save disabled until it has one) and opens it', async () => {
    const ctx = await open();
    await screen.findByText('Menu mn1');
    fireEvent.click(screen.getByRole('button', { name: 'New menu' }));
    const dialog = await screen.findByRole('dialog');
    const create = within(dialog).getByRole('button', { name: 'Create menu' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: '  Footer links ' } });
    await waitFor(() => expect(create.disabled).toBe(false));
    fireEvent.click(create);
    await waitFor(() => expect(ctx.site.state.menus.map(m => m.name)).toContain('Footer links'));
    expect(ctx.site.calls.find(c => c.method === 'POST' && c.path.endsWith('/sites/s1/menus'))?.body).toEqual({ name: 'Footer links', items: [] });
    await waitFor(() => expect(ctx.fake.state.path).toMatch(/menu=mn\d+/));
    expect(await screen.findByRole('button', { name: 'Back to menus' })).toBeTruthy();
  });

  it('hides New menu and Delete without site:edit', async () => {
    await open(['site:read']);
    await screen.findByText('Menu mn1');
    expect(screen.queryByRole('button', { name: 'New menu' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete Menu mn1' })).toBeNull();
    expect(screen.getByRole('button', { name: 'View Menu mn1' })).toBeTruthy();
  });

  it('deletes a menu after a confirmation', async () => {
    const ctx = await open();
    await screen.findByText('Menu mn1');
    await pickRowAction(rowOf('Menu mn1'), 'Delete');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(ctx.site.state.menus).toHaveLength(0));
    expect(await screen.findByText('No menus yet')).toBeTruthy();
  });

  it('refuses to delete the menu of the header or footer and says what to do', async () => {
    const ctx = await open(undefined, { override: (m, route) => (m === 'DELETE' && route === '/menus/mn1' ? json({ error: 'in use', code: 'in_use' }, 409) : undefined) });
    await screen.findByText('Menu mn1');
    await pickRowAction(rowOf('Menu mn1'), 'Delete');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(ctx.fake.state.notices.at(-1)).toEqual({ message: 'This menu is the header or footer of the site: choose another in Settings first.', kind: 'error' }));
    expect(ctx.site.state.menus).toHaveLength(1);
  });
});

describe('Menu editor', () => {
  it('shows the items with their links and opens from the list', async () => {
    await open(undefined, { menus: [menu('mn1', { name: 'Main', items: [sub('Home', { newTab: true }), sub('Docs', { children: [sub('Guide')] })] })] });
    fireEvent.click(await screen.findByRole('button', { name: 'Main' }));
    await screen.findByRole('button', { name: 'Back to menus' });
    expect(labels()).toEqual(['Home', 'Docs', 'Guide']);
    expect(screen.getByText('3 of 50 items')).toBeTruthy();
    expect((screen.getAllByRole('checkbox', { name: 'Open in a new tab' })[0] as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('list', { name: 'Sub-items of Docs' })).toBeTruthy();
    expect(within(groups()[0]).getByRole('textbox', { name: 'Address' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to menus' }));
    expect(await screen.findByText('Main')).toBeTruthy();
  });

  it('adds an item, with Save disabled until it has a label and a valid link', async () => {
    const ctx = await editor();
    await screen.findByDisplayValue('Home');
    expect(save().disabled).toBe(true); // nothing changed yet
    fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
    expect(labels()).toEqual(['Home', '']);
    expect(save().disabled).toBe(true);
    fireEvent.change(labelInputs()[1], { target: { value: 'About us' } });
    expect(save().disabled).toBe(true); // no link yet
    await setLink(groups()[1], 'about');
    expect((await screen.findAllByRole('alert')).some(a => /https:\/\//.test(a.textContent ?? ''))).toBe(true);
    expect(save().disabled).toBe(true);
    await setLink(groups()[1], '/about');
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(saves(ctx)).toHaveLength(1));
    expect(saves(ctx)[0].body).toEqual({ name: 'Menu mn1', items: [{ label: 'Home', link: link('/') }, { label: 'About us', link: link('/about') }] });
    expect(ctx.fake.state.notices.at(-1)).toEqual({ message: 'Menu mn1 saved', kind: 'success' });
    await waitFor(() => expect(save().disabled).toBe(true));
  });

  it('links to a page of the site', async () => {
    const ctx = await editor(undefined, { menus: [menu('mn1', { items: [] })] });
    await screen.findByText('This menu has no items');
    fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
    fireEvent.change(labelInputs()[0], { target: { value: 'Blog' } });
    const group = groups()[0];
    fireEvent.click(within(group).getByRole('combobox', { name: 'Type' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Page' }));
    fireEvent.click(await within(group).findByRole('combobox', { name: 'Page' }));
    fireEvent.click(await screen.findByRole('option', { name: /Blog/ }));
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(saves(ctx)).toHaveLength(1));
    expect(saves(ctx)[0].body).toEqual({ name: 'Menu mn1', items: [{ label: 'Blog', link: { type: 'page', pageId: 'p3' } }] });
  });

  it('needs a label of 1 to 100 characters and the menu a name', async () => {
    await editor();
    await screen.findByDisplayValue('Home');
    fireEvent.change(labelInputs()[0], { target: { value: '' } });
    expect(await screen.findByText('Give the item a label')).toBeTruthy();
    expect(save().disabled).toBe(true);
    fireEvent.change(labelInputs()[0], { target: { value: 'x'.repeat(101) } });
    expect(await screen.findByText('Use at most 100 characters')).toBeTruthy();
    fireEvent.change(labelInputs()[0], { target: { value: 'x'.repeat(100) } });
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: '' } });
    await waitFor(() => expect(save().disabled).toBe(true));
  });

  it('reorders with Move up and Move down, never past the ends', async () => {
    const ctx = await editor(undefined, { menus: [menu('mn1', { items: [sub('A'), sub('B'), sub('C')] })] });
    await screen.findByDisplayValue('A');
    expect((screen.getByRole('button', { name: 'Move A up' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Move C down' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Move C up' }));
    expect(labels()).toEqual(['A', 'C', 'B']);
    fireEvent.click(screen.getByRole('button', { name: 'Move A down' }));
    expect(labels()).toEqual(['C', 'A', 'B']);
    fireEvent.click(save());
    await waitFor(() => expect(items(ctx).map(i => i.label)).toEqual(['C', 'A', 'B']));
  });

  it('makes an item a sub-item, moves it out again, and adds sub-items', async () => {
    const ctx = await editor(undefined, { menus: [menu('mn1', { items: [sub('A'), sub('B'), sub('C')] })] });
    await screen.findByDisplayValue('A');
    expect((screen.getByRole('button', { name: 'Make A a sub-item of the item above' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Make B a sub-item of the item above' }));
    expect(screen.getByRole('list', { name: 'Sub-items of A' })).toBeTruthy();
    // A has a child now: it cannot become a child itself, and C could join it but a child cannot have children
    expect(screen.queryByRole('button', { name: 'Make B a sub-item of the item above' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add sub-item A' }));
    expect(labels()).toEqual(['A', 'B', '', 'C']);
    fireEvent.change(labelInputs()[2], { target: { value: 'D' } });
    await setLink(groups()[2], '#d');
    fireEvent.click(screen.getByRole('button', { name: 'Move D out of its parent' }));
    expect(labels()).toEqual(['A', 'B', 'D', 'C']);
    expect(screen.getAllByRole('list', { name: /Sub-items/ })).toHaveLength(1);
    fireEvent.click(await screen.findByRole('button', { name: 'Make D a sub-item of the item above' }));
    fireEvent.click(save());
    await waitFor(() => expect(saves(ctx)).toHaveLength(1));
    expect(items(ctx).map(i => [i.label, (i.children ?? []).map(c => c.label)])).toEqual([['A', ['B', 'D']], ['C', []]]);
  });

  it('removes an item', async () => {
    const ctx = await editor(undefined, { menus: [menu('mn1', { items: [sub('A'), sub('B')] })] });
    await screen.findByDisplayValue('A');
    fireEvent.click(screen.getByRole('button', { name: 'Remove A' }));
    expect(labels()).toEqual(['B']);
    fireEvent.click(save());
    await waitFor(() => expect(items(ctx).map(i => i.label)).toEqual(['B']));
  });

  it('has drag handles, and a menu of 50 items cannot get another', async () => {
    const fifty = Array.from({ length: 50 }, (_, i) => sub(`I${i}`));
    await editor(undefined, { menus: [menu('mn1', { items: fifty })] });
    await screen.findByDisplayValue('I0');
    expect(screen.getAllByRole('button', { name: /^Drag / })).toHaveLength(50);
    expect(screen.getByText('50 of 50 items')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Add item' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Add sub-item I0' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('A menu has at most 50 items.')).toBeTruthy();
  });

  it('deletes the menu after a confirmation, or says it is the header or footer (409)', async () => {
    const ctx = await editor(undefined, { override: (m, route) => (m === 'DELETE' && route === '/menus/mn1' ? json({ error: 'in use', code: 'in_use' }, 409) : undefined) });
    await screen.findByDisplayValue('Home');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(ctx.fake.state.notices.at(-1)?.message).toBe('This menu is the header or footer of the site: choose another in Settings first.'));
    expect(ctx.site.state.menus).toHaveLength(1);
  });

  it('shows a server refusal under the form', async () => {
    await editor(undefined, { override: (m, route) => (m === 'PUT' && route === '/menus/mn1' ? json({ error: 'A link points to a page that does not exist', code: 'invalid' }, 400) : undefined) });
    await screen.findByDisplayValue('Home');
    fireEvent.change(labelInputs()[0], { target: { value: 'Start' } });
    fireEvent.click(save());
    expect((await screen.findByText('A link points to a page that does not exist')).getAttribute('role')).toBe('alert');
  });
});

describe('Menu editor permissions', () => {
  it('is read-only without site:edit', async () => {
    await editor(['site:read']);
    await screen.findByDisplayValue('Home');
    expect(labelInputs().every(i => i.disabled)).toBe(true);
    expect(screen.queryByRole('button', { name: 'Save menu' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add item' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.getByText('You can look at this menu but not change it.')).toBeTruthy();
  });

  it('is read-only with an explanation while the menu is the header and the viewer lacks site:design', async () => {
    await editor(['site:read', 'site:edit'], { sites: [site('s1', { headerMenuId: 'mn1', homePageId: 'p1' })] });
    await screen.findByDisplayValue('Home');
    expect(screen.getByText(/header or footer of the site. Changing it needs the design permission/)).toBeTruthy();
    expect(labelInputs().every(i => i.disabled)).toBe(true);
    expect(screen.queryByRole('button', { name: 'Save menu' })).toBeNull();
    expect(screen.getByText('Header')).toBeTruthy();
  });

  it('can be changed with site:design', async () => {
    await editor(['site:read', 'site:edit', 'site:design'], { sites: [site('s1', { headerMenuId: 'mn1', homePageId: 'p1' })] });
    await screen.findByDisplayValue('Home');
    expect(labelInputs()[0].disabled).toBe(false);
    expect(screen.getByRole('button', { name: 'Save menu' })).toBeTruthy();
  });
});
