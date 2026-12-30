// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ALL, renderSite, unmountSite } from './test/mount';
import { page, part, type Options } from './test/server';
import type { PartKind } from './api';

beforeEach(() => localStorage.clear());
afterEach(unmountSite);

const text = (id: string, body: string) => ({ id, type: 'richText', settings: { body } });
const make = (id: string, kind: PartKind, name: string, extra = {}) => part(id, { kind, name, document: { version: 1, blocks: [text(`${id}-t`, `Text of ${name}`)] }, ...extra });

type Ctx = Awaited<ReturnType<typeof open>>;
const open = async (path: string, options: Options = {}, permissions = ALL) => {
  const ctx = await renderSite(path, options, permissions);
  await screen.findByTestId('part-editor');
  await screen.findByRole('tree', { name: 'Outline' });
  return ctx;
};
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const calls = (ctx: Ctx, method: string, suffix: string) => ctx.site.calls.filter(c => c.method === method && c.path.endsWith(suffix));
const nameField = () => screen.getByLabelText('Name') as HTMLInputElement;
const rename = (value: string) => fireEvent.change(nameField(), { target: { value } });
const blocks = () => screen.queryAllByRole('treeitem').map(r => r.getAttribute('aria-label'));

describe('the part editor', () => {
  it('opens a part on the editor canvas: its blocks, its name and kind, no publish and no page address', async () => {
    await open('/s1/parts/h1', { parts: [make('h1', 'header', 'Main header')] });
    expect(blocks()).toEqual([expect.stringContaining('Rich text')]);
    expect(nameField().value).toBe('Main header');
    expect(screen.getAllByRole('heading', { level: 2 })[0].textContent).toContain('Main header');
    expect(screen.getAllByRole('heading', { level: 2 })[0].textContent).toContain('Header');
    expect(screen.queryByRole('button', { name: /publish/i })).toBeNull();
    expect(screen.queryByLabelText(/Address|Slug/i)).toBeNull();
    expect(screen.getByTestId('preview-frame')).toBeTruthy();
  });

  it('shows "does not exist" for a part of another site or one that is gone, with a way back', async () => {
    const ctx = await renderSite('/s1/parts/nope', { parts: [] });
    expect(await screen.findByText('This part does not exist')).toBeTruthy();
    fireEvent.click(button('Back to Design'));
    await waitFor(() => expect(ctx.fake.state.path).toBe('/s1?tab=design'));
  });

  it('saves the name and the document with the revision, and keeps Save off until something changed', async () => {
    const ctx = await open('/s1/parts/h1', { parts: [make('h1', 'header', 'Main header', { revision: 3 })] });
    expect(button('Save').disabled).toBe(true);
    rename('Top bar');
    await waitFor(() => expect(button('Save').disabled).toBe(false));
    fireEvent.click(button('Save'));
    await waitFor(() => expect(calls(ctx, 'PUT', '/parts/h1')).toHaveLength(1));
    const body = calls(ctx, 'PUT', '/parts/h1')[0].body as { name: string; revision: number; document: { blocks: unknown[] } };
    expect(body.name).toBe('Top bar');
    expect(body.revision).toBe(3);
    expect(body.document.blocks).toHaveLength(1);
    await waitFor(() => expect(ctx.fake.state.notices.map(n => n.message)).toContain('Saved'));
    expect(button('Save').disabled).toBe(true);
    expect(ctx.site.state.parts[0].name).toBe('Top bar');
  });

  it('keeps Save off while the name is empty or longer than 100 characters, and says why under the field', async () => {
    await open('/s1/parts/h1', { parts: [make('h1', 'header', 'Main header')] });
    rename('   ');
    await waitFor(() => expect(button('Save').disabled).toBe(true));
    expect(screen.getByText('Enter a name.')).toBeTruthy();
    rename('x'.repeat(101));
    await waitFor(() => expect(screen.getByText('The name can have at most 100 characters.')).toBeTruthy());
    expect(button('Save').disabled).toBe(true);
    rename('Fine');
    await waitFor(() => expect(button('Save').disabled).toBe(false));
  });

  it('shows a taken name under the field', async () => {
    const ctx = await open('/s1/parts/h1', { parts: [make('h1', 'header', 'Main header'), make('h2', 'header', 'Other')] });
    rename('other');
    fireEvent.click(button('Save'));
    expect(await screen.findByText('Another part of this kind already has this name.')).toBeTruthy();
    expect(ctx.site.state.parts[0].name).toBe('Main header');
  });

  it('handles a revision conflict as the page editor does: reload, keep mine or dismiss', async () => {
    const ctx = await open('/s1/parts/h1', { parts: [make('h1', 'header', 'Main header')] });
    ctx.site.state.parts[0].revision = 5; // someone else saved
    rename('Mine');
    fireEvent.click(button('Save'));
    expect(await screen.findByText(/Someone else changed this part/)).toBeTruthy();
    fireEvent.click(button('Keep my edits'));
    await waitFor(() => expect(calls(ctx, 'PUT', '/parts/h1')).toHaveLength(2));
    expect((calls(ctx, 'PUT', '/parts/h1')[1].body as { revision: number }).revision).toBe(5);
    await waitFor(() => expect(screen.queryByText(/Someone else changed this part/)).toBeNull());
    expect(ctx.site.state.parts[0].name).toBe('Mine');
  });

  it('goes back to the page it was opened from, and to the area of its kind otherwise', async () => {
    const ctx = await open('/s1/parts/h1?back=%2Fs1%2Fpages%2Fp2', { parts: [make('h1', 'header', 'Main header')] });
    fireEvent.click(button(/^Back to /));
    await waitFor(() => expect(ctx.fake.state.path).toBe('/s1/pages/p2'));
    unmountSite();
    const second = await open('/s1/parts/f1', { parts: [make('f1', 'footer', 'Foot')] });
    fireEvent.click(button(/^Back to /));
    await waitFor(() => expect(second.fake.state.path).toBe('/s1?tab=design&view=footer'));
  });

  it('refuses an outside address as the way back', async () => {
    const ctx = await open('/s1/parts/h1?back=%2F%2Fevil.example', { parts: [make('h1', 'header', 'Main header')] });
    fireEvent.click(button(/^Back to /));
    await waitFor(() => expect(ctx.fake.state.path).toBe('/s1?tab=design&view=header'));
  });

  it('asks before leaving with unsaved edits', async () => {
    const ctx = await open('/s1/parts/h1', { parts: [make('h1', 'header', 'Main header')] });
    rename('Edited');
    fireEvent.click(button(/^Back to /));
    const d = await screen.findByRole('dialog');
    expect(within(d).getByText('Your changes to this part are not saved and will be lost.')).toBeTruthy();
    expect(ctx.fake.state.path).toBe('/s1/parts/h1');
    fireEvent.click(within(d).getByRole('button', { name: 'Keep editing' }));
    expect(ctx.fake.state.path).toBe('/s1/parts/h1');
  });
});

describe('the part editor: blocks', () => {
  const library = async () => {
    fireEvent.click(screen.getByRole('tab', { name: 'Blocks' }));
    return screen.getByRole('region', { name: 'Blocks' });
  };
  const cards = () => [...document.querySelectorAll<HTMLElement>('[data-card]')].map(c => c.dataset.blockType);

  it('does not offer the shared block inside a part, whatever the kind', async () => {
    for (const kind of ['header', 'footer', 'shared', 'snippet', 'template'] as PartKind[]) {
      await open(`/s1/parts/p-${kind}`, { parts: [make(`p-${kind}`, kind, `Part ${kind}`)] });
      await library();
      expect(cards(), kind).not.toContain('shared');
      expect(cards(), kind).toContain('richText');
      unmountSite();
    }
  });

  it('offers the menu and the logo in a header and in a footer', async () => {
    for (const kind of ['header', 'footer'] as PartKind[]) {
      await open(`/s1/parts/c-${kind}`, { parts: [make(`c-${kind}`, kind, `Chrome ${kind}`)] });
      await library();
      expect(cards(), kind).toEqual(expect.arrayContaining(['menu', 'logo']));
      unmountSite();
    }
  });

  it('has no Saved group in the part editor', async () => {
    await open('/s1/parts/h1', { parts: [make('h1', 'header', 'Main header')] });
    await library();
    expect(screen.queryByTestId('library-saved')).toBeNull();
  });
});

describe('the part editor: permissions', () => {
  it('shows a header read-only without the design permission (Save off, a note, no block library)', async () => {
    await open('/s1/parts/h1', { parts: [make('h1', 'header', 'Main header')] }, ['site:read', 'site:edit']);
    expect(screen.getByText(/changing it needs the design permission/)).toBeTruthy();
    expect(nameField().disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Blocks' })).toBeNull();
  });

  it('edits a shared block with site:edit alone', async () => {
    const ctx = await open('/s1/parts/s1', { parts: [make('s1', 'shared', 'Promo')] }, ['site:read', 'site:edit']);
    expect(nameField().disabled).toBe(false);
    rename('Promo 2');
    await waitFor(() => expect(button('Save').disabled).toBe(false));
    fireEvent.click(button('Save'));
    await waitFor(() => expect(calls(ctx, 'PUT', '/parts/s1')).toHaveLength(1));
  });

  it('is read-only for a viewer of a shared block', async () => {
    await open('/s1/parts/s1', { parts: [make('s1', 'shared', 'Promo')] }, ['site:read']);
    expect(nameField().disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });
});

describe('the part editor: other fixtures', () => {
  it('opens a page template: it is rendered as a page, not as a part', async () => {
    await open('/s1/parts/t1', { parts: [make('t1', 'template', 'Landing page')], pages: [page('p1', { slug: '', path: '/', title: 'Home' })] });
    expect(screen.getAllByRole('heading', { level: 2 })[0].textContent).toContain('Page template');
  });
});
