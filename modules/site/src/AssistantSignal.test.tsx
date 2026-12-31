// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderSite, unmountSite } from './test/mount';
import { page, site } from './test/server';

afterEach(unmountSite);

const gets = (s: Awaited<ReturnType<typeof renderSite>>['site'], suffix: RegExp) => s.calls.filter(c => c.method === 'GET' && suffix.test(c.path.split('?')[0])).length;

describe('the page context for the AI assistant', () => {
  it('a site publishes plugin site, kind site, its id and name', async () => {
    const { fake } = await renderSite('/s1');
    await waitFor(() => expect(fake.state.page).toMatchObject({ plugin: 'site', kind: 'site', id: 's1' }));
    expect(fake.state.page?.title).toBeTruthy();
  });

  it('an open page publishes kind page with `<site>/<page>` as id and its title', async () => {
    const { fake } = await renderSite('/s1/pages/p2');
    await screen.findByRole('tree', { name: 'Outline' });
    await waitFor(() => expect(fake.state.page).toMatchObject({ plugin: 'site', kind: 'page', id: 's1/p2', title: 'About' }));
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
