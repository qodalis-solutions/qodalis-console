// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { renderSite, unmountSite } from './test/mount';
import { site } from './test/server';

afterEach(unmountSite);

const posts = (s: Awaited<ReturnType<typeof renderSite>>['site'], suffix: string, method = 'POST') => s.calls.filter(c => c.method === method && c.path.endsWith(suffix));
const field = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;
const manySites = (n: number) => Array.from({ length: n }, (_, i) => site(`s${i + 1}`, { name: `Site ${i + 1}` }));

describe('sites list', () => {
  it('shows a card per site with its address, state, pages and language, and opens one', async () => {
    const { fake } = await renderSite('/', {
      sites: [
        site('s1', { name: 'Docs', pathPrefix: '/docs', url: '/docs', hosts: ['docs.example.com'], activeVersionId: 'v1', pageCount: 3, language: 'de' }),
        site('s2', { name: 'Root site', pageCount: 1 }),
      ],
    });
    const docs = await screen.findByRole('button', { name: 'Open Docs' });
    expect(docs.textContent).toContain('/docs');
    expect(docs.textContent).toContain('docs.example.com');
    expect(docs.textContent).toContain('Live');
    expect(docs.textContent).toContain('3 pages');
    expect(docs.textContent).toContain('Language: de');
    const root = screen.getByRole('button', { name: 'Open Root site' });
    expect(root.textContent).toContain('This server root');
    expect(root.textContent).toContain('Not published');
    expect(root.textContent).toContain('1 page');
    expect(root.textContent).toContain('Any host');
    fireEvent.click(docs);
    expect(fake.state.path).toBe('/s1');
  });

  it('is paged by the server and keeps the page in the URL', async () => {
    const { site: server, fake } = await renderSite('/', { sites: manySites(25) });
    await screen.findByRole('button', { name: 'Open Site 1' });
    expect(screen.queryByRole('button', { name: 'Open Site 21' })).toBeNull();
    expect(server.calls.some(c => c.path.includes('/sites?') && c.path.includes('page=1'))).toBe(true);
    unmountSite();
    const second = await renderSite('/?page=2', { sites: manySites(25) });
    expect(await screen.findByRole('button', { name: 'Open Site 21' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open Site 1' })).toBeNull();
    expect(second.site.calls.some(c => c.path.includes('page=2'))).toBe(true);
    void fake;
  });

  it('shows an explanation and New site when there are no sites', async () => {
    await renderSite('/', { sites: [] });
    expect(await screen.findByText('No sites yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New site' })).toBeTruthy();
  });

  it('tells a reader without site:admin to ask an administrator', async () => {
    await renderSite('/', { sites: [] }, ['site:read']);
    expect(await screen.findByText(/Ask an administrator/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New site' })).toBeNull();
  });

  it('shows a load failure with Retry', async () => {
    let fail = true;
    await renderSite('/', { override: (method, route) => (fail && method === 'GET' && route === '/sites' ? json({ error: 'boom' }, 500) : undefined) });
    expect(await screen.findByText('Could not load the sites')).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }));
    expect(await screen.findByRole('button', { name: 'Open Site s1' })).toBeTruthy();
  });

  it('hides New site and Delete from a viewer with site:read only', async () => {
    await renderSite('/', {}, ['site:read']);
    await screen.findByRole('button', { name: 'Open Site s1' });
    expect(screen.queryByRole('button', { name: 'New site' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
  });
});

describe('new site', () => {
  it('creates a site with a normalized prefix and hosts, then opens it', async () => {
    const { site: server, fake } = await renderSite('/');
    await screen.findByRole('button', { name: 'Open Site s1' });
    fireEvent.click(screen.getByRole('button', { name: 'New site' }));
    const submit = await screen.findByRole('button', { name: 'Create site' });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field(/^Name/), { target: { value: '  Help centre ' } });
    fireEvent.change(field(/^Path prefix/), { target: { value: 'help/' } });
    fireEvent.change(field(/^Hosts/), { target: { value: 'Help.Example.com, other.example.com\nHelp.example.com' } });
    fireEvent.change(field(/^Language/), { target: { value: 'pt-BR' } });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Create site' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Create site' }));
    await waitFor(() => expect(posts(server, '/sites')).toHaveLength(1));
    expect(posts(server, '/sites')[0].body).toEqual({ name: 'Help centre', pathPrefix: '/help', hosts: ['help.example.com', 'other.example.com'], language: 'pt-BR' });
    await waitFor(() => expect(fake.state.path).toMatch(/^\/s\d+$/));
    expect(fake.state.notices.some(n => n.kind === 'success')).toBe(true);
  });

  it('keeps Create site disabled for a bad prefix, bad hosts and a bad language', async () => {
    await renderSite('/');
    await screen.findByRole('button', { name: 'Open Site s1' });
    fireEvent.click(screen.getByRole('button', { name: 'New site' }));
    await screen.findByRole('button', { name: 'Create site' });
    fireEvent.change(field(/^Name/), { target: { value: 'X' } });
    const enabled = () => !(screen.getByRole('button', { name: 'Create site' }) as HTMLButtonElement).disabled;
    await waitFor(() => expect(enabled()).toBe(true));

    for (const [label, bad, message] of [
      [/^Path prefix/, '/Bad Prefix', /1 to 3 segments/],
      [/^Path prefix/, '/api', /cannot be api, ws or qd/],
      [/^Path prefix/, '/a/b/c/d', /At most 3 segments/],
      [/^Hosts/, 'example.com:8080', /Host names only/],
      [/^Language/, 'english', /language tag/],
    ] as const) {
      fireEvent.change(field(label), { target: { value: bad } });
      fireEvent.blur(field(label));
      await waitFor(() => expect(enabled()).toBe(false));
      expect((await screen.findAllByText(message)).length).toBeGreaterThan(0);
      fireEvent.change(field(label), { target: { value: label.source.includes('Language') ? 'en' : '' } });
      await waitFor(() => expect(enabled()).toBe(true));
    }
  });

  it('shows an address_taken refusal under the prefix and keeps the dialog open', async () => {
    const { site: server } = await renderSite('/', {
      override: (method, route) => (method === 'POST' && route === '/sites' ? json({ error: 'taken', code: 'address_taken' }, 409) : undefined),
    });
    await screen.findByRole('button', { name: 'Open Site s1' });
    fireEvent.click(screen.getByRole('button', { name: 'New site' }));
    await screen.findByRole('button', { name: 'Create site' });
    fireEvent.change(field(/^Name/), { target: { value: 'Dup' } });
    fireEvent.change(field(/^Path prefix/), { target: { value: '/dup' } });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Create site' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Create site' }));
    expect(await screen.findByText(/Another site already answers at this address/)).toBeTruthy();
    expect(field(/^Path prefix/).getAttribute('aria-invalid')).toBe('true');
    expect(posts(server, '/sites')).toHaveLength(1);
  });

  it('maps a 400 with a field onto that field', async () => {
    await renderSite('/', {
      override: (method, route) => (method === 'POST' && route === '/sites' ? json({ error: 'Not a valid language', code: 'invalid', field: 'language' }, 400) : undefined),
    });
    await screen.findByRole('button', { name: 'Open Site s1' });
    fireEvent.click(screen.getByRole('button', { name: 'New site' }));
    await screen.findByRole('button', { name: 'Create site' });
    fireEvent.change(field(/^Name/), { target: { value: 'Lang' } });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Create site' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Create site' }));
    expect(await screen.findByText('Not a valid language')).toBeTruthy();
    expect(field(/^Language/).getAttribute('aria-invalid')).toBe('true');
  });
});

describe('delete site', () => {
  it('asks for the site name and says everything goes', async () => {
    const { site: server } = await renderSite('/', { sites: [site('s1', { name: 'Docs' }), site('s2', { name: 'Blog' })] });
    await screen.findByRole('button', { name: 'Open Docs' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete Docs' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/all its pages, versions, uploaded files, forms and submissions/)).toBeTruthy();
    const submit = within(dialog).getByRole('button', { name: 'Delete site' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    const input = within(dialog).getByLabelText('Type the site name to confirm');
    fireEvent.change(input, { target: { value: 'docs' } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(input, { target: { value: 'Docs' } });
    await waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.click(submit);
    await waitFor(() => expect(posts(server, '/sites/s1', 'DELETE')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Open Docs' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Open Blog' })).toBeTruthy();
  });

  it('shows the server refusal in the dialog', async () => {
    await renderSite('/', { override: (method, route) => (method === 'DELETE' && route === '/sites/s1' ? json({ error: 'nope' }, 500) : undefined) });
    await screen.findByRole('button', { name: 'Open Site s1' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete Site s1' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Type the site name to confirm'), { target: { value: 'Site s1' } });
    await waitFor(() => expect((within(dialog).getByRole('button', { name: 'Delete site' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete site' }));
    expect(await within(dialog).findByText(/Could not delete the site/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open Site s1' })).toBeTruthy();
  });
});
