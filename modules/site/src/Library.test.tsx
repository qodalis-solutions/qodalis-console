// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { PartKind } from './api';
import { renderSite, unmountSite } from './test/mount';
import { page, part, type Options } from './test/server';

beforeEach(() => localStorage.clear());
afterEach(unmountSite);

type Ctx = Awaited<ReturnType<typeof open>>;
const open = async (options: Options = {}, permissions?: string[], path = '/s1/pages/p2') => {
  const ctx = await renderSite(path, options, permissions);
  await screen.findByRole('tree', { name: 'Outline' });
  return ctx;
};
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const rows = () => screen.queryAllByRole('treeitem').map(r => r.getAttribute('aria-label'));
const showLayers = () => fireEvent.click(screen.getByRole('tab', { name: 'Layers' }));
const calls = (ctx: Ctx, method: string, suffix: string) => ctx.site.calls.filter(c => c.method === method && c.path.endsWith(suffix));
const made = (id: string, kind: PartKind, name: string, blocks: unknown[] = []) => part(id, { kind, name, document: { version: 1, blocks: blocks as never } });
const saved = () => screen.getByTestId('library-saved');
const showBlocks = () => fireEvent.click(screen.getByRole('tab', { name: 'Blocks' }));
const dialog = () => screen.findByRole('dialog');
const typeName = (d: HTMLElement, value: string) => fireEvent.change(within(d).getByLabelText(/^Name/), { target: { value } });
const moreActions = async (itemName: string, rowName: RegExp = /^Hero/) => {
  fireEvent.click(screen.getByRole('treeitem', { name: rowName }));
  fireEvent.click(button('More actions'));
  fireEvent.click(await screen.findByRole('menuitem', { name: itemName }));
};

const PARTS = () => [
  made('sn1', 'snippet', 'Call to action', [{ id: 'cta', type: 'richText', settings: { body: 'Join us' } }]),
  made('sh1', 'shared', 'Promo banner', [{ id: 'pb', type: 'richText', settings: { body: 'Promo' } }]),
  made('h1', 'header', 'Main header'),
];

describe('the Saved group of the block library', () => {
  it('lists the saved blocks and the shared blocks (not headers, footers or templates) under the categories', async () => {
    await open({ parts: [...PARTS(), made('t1', 'template', 'Landing')] });
    showBlocks();
    await within(saved()).findByText('Call to action');
    expect(within(saved()).getByText('Promo banner')).toBeTruthy();
    expect(within(saved()).queryByText('Main header')).toBeNull();
    expect(within(saved()).queryByText('Landing')).toBeNull();
    expect(within(saved()).getByText('Saved')).toBeTruthy();
  });

  it('inserts a saved block as a copy of its blocks (the part is fetched, the page gets new blocks)', async () => {
    const ctx = await open({ parts: PARTS() });
    showBlocks();
    fireEvent.click(await within(saved()).findByRole('button', { name: 'Add saved block Call to action' }));
    await waitFor(() => expect(calls(ctx, 'GET', '/parts/sn1')).toHaveLength(1));
    showLayers();
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(rows().some(l => l?.includes('Join us'))).toBe(true);
    expect(calls(ctx, 'GET', '/parts/sn1')).toHaveLength(1);
    expect(ctx.fake.state.notices.map(n => n.message)).toContain('Added Call to action as a copy');
    // the page holds the copy, not a link: nothing was written to the part and the block is a plain text block
    expect(calls(ctx, 'PUT', '/parts/sn1')).toHaveLength(0);
    expect(rows().filter(l => l?.startsWith('Shared'))).toHaveLength(0);
  });

  it('inserts a shared block as a `shared` block that points at the part', async () => {
    const ctx = await open({ parts: PARTS() });
    showBlocks();
    const addShared = await within(saved()).findByRole('button', { name: 'Add shared block Promo banner' }) as HTMLButtonElement;
    expect(addShared.disabled, addShared.title).toBe(false);
    fireEvent.click(addShared);
    showLayers();
    await waitFor(() => expect(rows(), JSON.stringify(rows())).toHaveLength(3));
    fireEvent.click(button('Save'));
    await waitFor(() => expect(calls(ctx, 'PUT', '/pages/p2')).toHaveLength(1));
    const body = calls(ctx, 'PUT', '/pages/p2')[0].body as { document: { blocks: Array<{ type: string; settings: { part?: string } }> } };
    const block = body.document.blocks.find(b => b.type === 'shared');
    expect(block?.settings.part).toBe('sh1');
    expect(calls(ctx, 'GET', '/parts/sh1')).toHaveLength(0);
  });

  it('narrows with the search and says when there is nothing saved', async () => {
    await open({ parts: PARTS() });
    showBlocks();
    await within(saved()).findByText('Call to action');
    fireEvent.change(screen.getByLabelText('Search blocks'), { target: { value: 'promo' } });
    expect(within(saved()).queryByText('Call to action')).toBeNull();
    expect(within(saved()).getByText('Promo banner')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search blocks'), { target: { value: 'zzzz' } });
    expect(screen.queryByTestId('library-saved')).toBeNull();
    unmountSite();
    await open({ parts: [] });
    showBlocks();
    expect(await within(saved()).findByText(/No saved or shared blocks yet/)).toBeTruthy();
  });

  it('is not there for a viewer (no block library at all)', async () => {
    await open({ parts: PARTS() }, ['site:read']);
    expect(screen.queryByRole('tab', { name: 'Blocks' })).toBeNull();
    expect(screen.queryByTestId('library-saved')).toBeNull();
  });
});

describe('Save as reusable block and Convert to shared block', () => {
  it('saves a block (with what is inside it) as a saved block after asking for a name', async () => {
    const ctx = await open({ parts: [] });
    await moreActions('Save as reusable block');
    const d = await dialog();
    expect((within(d).getByLabelText(/^Name/) as HTMLInputElement).value).toBe('Hero');
    const save = within(d).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    typeName(d, '   ');
    await waitFor(() => expect(save.disabled).toBe(true));
    typeName(d, 'Big hero');
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(calls(ctx, 'POST', '/sites/s1/parts')).toHaveLength(1));
    const body = calls(ctx, 'POST', '/sites/s1/parts')[0].body as { kind: string; name: string; document: { blocks: Array<{ id: string; type: string }> } };
    expect(body.kind).toBe('snippet');
    expect(body.name).toBe('Big hero');
    expect(body.document.blocks).toHaveLength(1);
    expect(body.document.blocks[0].type).toBe('hero');
    await waitFor(() => expect(ctx.fake.state.notices.map(n => n.message)).toContain('Saved the block as Big hero'));
    // the page is not changed by it
    expect(rows()).toHaveLength(2);
    expect(button('Save').disabled).toBe(true);
  });

  it('shows a taken name under the field and keeps the dialog open', async () => {
    await open({ parts: [made('sn1', 'snippet', 'Big hero')] });
    await moreActions('Save as reusable block');
    const d = await dialog();
    typeName(d, 'big hero');
    fireEvent.click(within(d).getByRole('button', { name: 'Save' }));
    expect(await within(d).findByText('Another part of this kind already has this name.')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('converts a block into a shared block: the part is made, the block is replaced by a `shared` block (one undo step)', async () => {
    const ctx = await open({ parts: [] });
    await moreActions('Convert to shared block');
    const d = await dialog();
    typeName(d, 'Hero for all');
    fireEvent.click(within(d).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(ctx, 'POST', '/sites/s1/parts')).toHaveLength(1));
    expect((calls(ctx, 'POST', '/sites/s1/parts')[0].body as { kind: string }).kind).toBe('shared');
    const created = ctx.site.state.parts[0];
    await waitFor(() => expect(rows()[0]).toMatch(/^Shared block/));
    expect(rows()).toHaveLength(2);
    fireEvent.click(button('Save'));
    await waitFor(() => expect(calls(ctx, 'PUT', '/pages/p2')).toHaveLength(1));
    const body = calls(ctx, 'PUT', '/pages/p2')[0].body as { document: { blocks: Array<{ type: string; settings: { part?: string } }> } };
    expect(body.document.blocks[0]).toMatchObject({ type: 'shared', settings: { part: created.id } });
    expect(ctx.fake.state.notices.map(n => n.message)).toContain('The block is now the shared block Hero for all');
  });

  it('does not offer to convert a shared block', async () => {
    const shared = { id: 'sb', type: 'shared', settings: { part: 'sh1' } };
    await open({ parts: PARTS(), pages: [page('p2', { document: { version: 1, blocks: [shared] } })] });
    fireEvent.click(screen.getByRole('treeitem', { name: /^Shared block/ }));
    fireEvent.click(button('More actions'));
    expect(await screen.findByRole('menuitem', { name: 'Save as reusable block' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Convert to shared block' })).toBeNull();
  });

  it('refuses to convert a block that holds a shared block, with the reason', async () => {
    const section = { id: 'sec', type: 'section', settings: {}, children: [{ id: 'sb', type: 'shared', settings: { part: 'sh1' } }] };
    const ctx = await open({ parts: PARTS(), pages: [page('p2', { document: { version: 1, blocks: [section] } })] });
    await moreActions('Convert to shared block', /^Section/);
    expect(ctx.fake.state.notices.map(n => n.message)).toContain('This block holds a shared block. A shared block cannot hold another one, so it cannot be converted.');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls(ctx, 'POST', '/sites/s1/parts')).toHaveLength(0);
  });
});

describe('page templates', () => {
  it('saves the page as a template from the More menu (name asked, document of the draft)', async () => {
    const ctx = await open({ parts: [] });
    fireEvent.click(button('More'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Save page as template' }));
    const d = await dialog();
    expect((within(d).getByLabelText(/^Name/) as HTMLInputElement).value).toBe('About');
    typeName(d, 'About layout');
    fireEvent.click(within(d).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls(ctx, 'POST', '/sites/s1/parts')).toHaveLength(1));
    const body = calls(ctx, 'POST', '/sites/s1/parts')[0].body as { kind: string; name: string; document: { blocks: unknown[] } };
    expect(body).toMatchObject({ kind: 'template', name: 'About layout' });
    expect(body.document.blocks).toHaveLength(2);
    await waitFor(() => expect(ctx.fake.state.notices.map(n => n.message)).toContain('Saved the page as the template About layout'));
  });

  it('does not offer it to a viewer', async () => {
    await open({}, ['site:read']);
    fireEvent.click(button('More'));
    await screen.findByRole('menuitem', { name: 'Page settings' });
    expect(screen.queryByRole('menuitem', { name: 'Save page as template' })).toBeNull();
  });

  it('starts a new page from a saved template: the template\'s document is the new page\'s', async () => {
    const doc = { version: 1, blocks: [{ id: 'x1', type: 'richText', settings: { body: 'From the template' } }] };
    const ctx = await renderSite('/s1?tab=pages', { parts: [part('t1', { kind: 'template', name: 'Landing copy', document: doc as never })] });
    fireEvent.click(await screen.findByRole('button', { name: 'Add page' }));
    const d = await dialog();
    fireEvent.click(await within(d).findByRole('radio', { name: /Landing copy/ }));
    fireEvent.change(within(d).getByLabelText(/^Title/), { target: { value: 'Fresh page' } });
    fireEvent.click(within(d).getByRole('button', { name: 'Add page' }));
    await waitFor(() => expect(calls(ctx, 'POST', '/sites/s1/pages')).toHaveLength(1));
    const body = calls(ctx, 'POST', '/sites/s1/pages')[0].body as { title: string; document: typeof doc };
    expect(body.title).toBe('Fresh page');
    expect(body.document).toEqual(doc);
    expect(calls(ctx, 'GET', '/parts/t1')).toHaveLength(1);
  });
});

describe('editing the parts a page shows', () => {
  const frame = () => screen.getByTestId('preview-frame') as HTMLIFrameElement;
  const load = (html: string) => {
    const doc = frame().contentDocument!;
    doc.body.innerHTML = html;
    fireEvent.load(frame());
    return doc;
  };
  const dbl = (el: Element) => el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));

  it('opens the part editor on a double click on the header, with the page as the way back', async () => {
    const ctx = await open({ parts: PARTS() });
    const doc = load('<header data-qs-part="h1"><p id="x">Header</p></header><div data-block-id="p2-h">Hero</div>');
    dbl(doc.getElementById('x')!);
    await waitFor(() => expect(ctx.fake.state.path).toBe('/s1/parts/h1?back=%2Fs1%2Fpages%2Fp2'));
  });

  it('asks before leaving a page with unsaved edits, and stays when asked to', async () => {
    const ctx = await open({ parts: PARTS() });
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: 'About us' } });
    const doc = load('<div data-block-id="sh" data-qs-part="sh1"><p id="y">Shared</p></div>');
    dbl(doc.getElementById('y')!);
    const d = await dialog();
    fireEvent.click(within(d).getByRole('button', { name: 'Keep editing' }));
    expect(ctx.fake.state.path).toBe('/s1/pages/p2');
  });
});
