// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderSite, unmountSite } from './test/mount';
import { page, part, site } from './test/server';

afterEach(unmountSite);

const gets = (s: Awaited<ReturnType<typeof renderSite>>['site'], suffix: RegExp) => s.calls.filter(c => c.method === 'GET' && suffix.test(c.path.split('?')[0])).length;

describe('the page context for the AI assistant', () => {
  it('a site publishes plugin site, kind site, its id and name', async () => {
    const { fake } = await renderSite('/s1');
    await waitFor(() => expect(fake.state.page).toMatchObject({ plugin: 'site', kind: 'site', id: 's1' }));
    expect(fake.state.page?.title).toBeTruthy();
  });

  it('an open page publishes kind page with the page id alone as id (the site stays in data) and its title', async () => {
    const { fake } = await renderSite('/s1/pages/p2');
    await screen.findByRole('tree', { name: 'Outline' });
    await waitFor(() => expect(fake.state.page).toMatchObject({ plugin: 'site', kind: 'page', id: 'p2', title: 'About', data: { siteId: 's1', pageId: 'p2' } }));
  });

  it('the context is cleared when the page unmounts', async () => {
    const { fake } = await renderSite('/s1');
    await waitFor(() => expect(fake.state.page).toBeDefined());
    unmountSite();
    expect(fake.state.page).toBeUndefined();
  });
});

describe('the data-changed signal of the assistant', () => {
  it('the sites list is read again', async () => {
    const { site: s, fake } = await renderSite('/', { sites: [site('s1', { name: 'Docs' })] });
    await screen.findByRole('button', { name: 'Open Docs' });
    const before = gets(s, /\/sites$/);
    fake.context.notifyDataChanged?.();
    await waitFor(() => expect(gets(s, /\/sites$/)).toBeGreaterThan(before), { timeout: 3000 });
  });

  it('the site is read again', async () => {
    const { site: s, fake } = await renderSite('/s1');
    await waitFor(() => expect(fake.state.page).toBeDefined());
    const before = gets(s, /\/sites\/s1$/);
    fake.context.notifyDataChanged?.();
    await waitFor(() => expect(gets(s, /\/sites\/s1$/)).toBeGreaterThan(before), { timeout: 3000 });
  });

  it('an open page is read again when nothing is unsaved', async () => {
    const { site: s, fake } = await renderSite('/s1/pages/p2', { pages: [page('p1', { slug: '', path: '/', title: 'Home' }), page('p2', { path: '/about', slug: 'about', title: 'About' })] });
    await screen.findByRole('tree', { name: 'Outline' });
    const before = gets(s, /\/pages\/p2$/);
    fake.context.notifyDataChanged?.();
    await waitFor(() => expect(gets(s, /\/pages\/p2$/)).toBeGreaterThan(before), { timeout: 3000 });
  });

  it('an open page with unsaved edits is not read again, so the edits are not lost', async () => {
    const { site: s, fake } = await renderSite('/s1/pages/p2');
    await screen.findByRole('tree', { name: 'Outline' });
    fireEvent.change(document.querySelector('textarea')!, { target: { value: 'Changed text' } });
    await waitFor(() => expect(document.querySelector('textarea')!.value).toBe('Changed text'));
    const before = gets(s, /\/pages\/p2$/);
    fake.context.notifyDataChanged?.();
    await new Promise(r => setTimeout(r, 1500));
    expect(gets(s, /\/pages\/p2$/)).toBe(before);
    expect(document.querySelector('textarea')!.value).toBe('Changed text');
  });
});

describe('the part editor and the data-changed signal', () => {
  it('after one save the editor is not replaced by the signal (it compares with the part it shows)', async () => {
    const { site: s, fake } = await renderSite('/s1/parts/a', { parts: [part('a', { kind: 'shared', name: 'Promo', updatedAt: '2026-01-01T00:00:00Z' })] });
    const editor = await screen.findByTestId('part-editor');
    const name = document.getElementById('part-name') as HTMLInputElement;
    // the name field is on the part's settings panel, which a wide screen shows beside the canvas
    fireEvent.change(name, { target: { value: 'Promo 2' } });
    fireEvent.click(await screen.findByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(s.calls.filter(c => c.method === 'PUT' && c.path.endsWith('/parts/a'))).toHaveLength(1));
    const before = gets(s, /\/parts\/a$/);
    fake.context.notifyDataChanged?.();
    await waitFor(() => expect(gets(s, /\/parts\/a$/)).toBeGreaterThan(before), { timeout: 3000 });
    await new Promise(r => setTimeout(r, 200));
    expect(editor.isConnected).toBe(true);
  });
});
