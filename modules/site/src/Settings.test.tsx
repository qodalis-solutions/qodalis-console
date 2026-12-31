// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, json } from '@qodalis/console-kit/testing';
import { renderSite, unmountSite } from './test/mount';
import { site } from './test/server';

// A stand-in for the media picker: one button that picks m2
vi.mock('./pickers/MediaPicker', () => ({
  default: ({ id, label, value, onChange, disabled }: { id?: string; label: string; value: string | null; onChange: (id: string | null) => void; disabled?: boolean }) => (
    <div>
      <button id={id} type="button" aria-label={`${label}: ${value ?? 'none'}`} disabled={disabled} onClick={() => onChange('m2')}>{`${label}: ${value ?? 'none'}`}</button>
      <button type="button" disabled={disabled} onClick={() => onChange(null)}>{`Clear ${label}`}</button>
    </div>
  ),
}));

afterEach(unmountSite);

const open = (path: string, permissions?: string[], options = {}) => renderSite(`/s1?tab=settings${path}`, options, permissions);
const field = (name: string | RegExp) => screen.getByLabelText(typeof name === 'string' ? new RegExp(`^${name}`) : name) as HTMLInputElement;
const type = (name: string | RegExp, value: string) => {
  fireEvent.change(field(name), { target: { value } });
  fireEvent.blur(field(name));
};
const calls = (ctx: Awaited<ReturnType<typeof open>>, method: string, path: string) => ctx.site.calls.filter(c => c.method === method && c.path.endsWith(path));
const puts = (ctx: Awaited<ReturnType<typeof open>>) => ctx.site.calls.filter(c => c.method === 'PUT' && c.path.endsWith('/sites/s1'));
const saveButton = (region: string) => within(screen.getByRole('region', { name: region })).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
const settled = async () => new Promise(r => setTimeout(r, 450));

describe('Settings → General', () => {
  const general = (permissions?: string[], options = {}) => open('', permissions, options);

  it('has one required "Site name" and the title for the browser tab only under Advanced; sends only what changed', async () => {
    const ctx = await general(undefined, { sites: [site('s1', { name: 'Docs', title: 'Docs' })] });
    await screen.findByDisplayValue('Docs');
    expect(screen.queryByLabelText(/^Site title/)).toBeNull();
    expect(screen.getByText('Advanced')).toBeTruthy();
    // The save bar appears only when something changed
    expect(within(screen.getByRole('region', { name: 'General' })).queryByRole('button', { name: 'Save' })).toBeNull();
    type('Description', ' About docs ');
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('region', { name: 'General' })).getByRole('button', { name: 'Logo: none' }));
    expect(saveButton('General').disabled).toBe(false);
    fireEvent.click(saveButton('General'));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ description: 'About docs', logoMediaId: 'm2' });
    await waitFor(() => expect(ctx.fake.state.notices).toContainEqual({ message: 'Settings saved', kind: 'success' }));
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'General' })).queryByRole('button', { name: 'Save' })).toBeNull());
  });

  it('puts Advanced at the end of the form and Discard takes the changes back', async () => {
    await general(undefined, { sites: [site('s1', { name: 'Docs', title: 'Docs' })] });
    await screen.findByDisplayValue('Docs');
    const region = screen.getByRole('region', { name: 'General' });
    const advanced = within(region).getByRole('button', { name: 'Advanced' });
    expect(advanced.getAttribute('aria-expanded')).toBe('false');
    const last = within(region).getAllByRole('button').filter(b => b === advanced || b.textContent === 'Logo: none');
    expect(last[last.length - 1]).toBe(advanced);
    type('Site name', 'Manual');
    fireEvent.click(within(region).getByRole('button', { name: 'Discard' }));
    expect((field('Site name')).value).toBe('Docs');
    expect(within(region).queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('sends the name as the title when the override is empty, so renaming renames the tab title', async () => {
    const ctx = await general(undefined, { sites: [site('s1', { name: 'Docs', title: 'Docs' })] });
    await screen.findByDisplayValue('Docs');
    type('Site name', 'Manual');
    fireEvent.click(saveButton('General'));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ name: 'Manual', title: 'Manual' });
  });

  it('shows the override filled for a site whose title differs, and clearing it sends the name', async () => {
    const ctx = await general(undefined, { sites: [site('s1', { name: 'Docs', title: 'Docs | Qodalis' })] });
    const override = (await screen.findByDisplayValue('Docs | Qodalis')) as HTMLInputElement;
    expect(screen.getByRole('button', { name: 'Advanced' }).getAttribute('aria-expanded')).toBe('true');
    expect(override).toBeTruthy();
    type('Title for browser tab and search results', '');
    fireEvent.click(saveButton('General'));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ title: 'Docs' });
  });

  it('no longer has the default header and footer; the built-in box shows while one is built-in', async () => {
    await general(undefined, { sites: [site('s1', { name: 'Docs', header: 'h1', footer: null })] });
    await screen.findByDisplayValue('Docs');
    expect(screen.queryByRole('combobox', { name: 'Default header' })).toBeNull();
    const box = screen.getByRole('region', { name: 'Built-in header and footer' });
    expect(within(box).getByText(/only affect the built-in header and footer/)).toBeTruthy();
    expect(within(box).getByLabelText('Header menu')).toBeTruthy();
    expect(within(box).getByLabelText('Footer text')).toBeTruthy();
    expect(within(box).getByRole('button', { name: 'Design your own header' })).toBeTruthy();
  });

  it('hides the built-in box when the header and the footer are the site’s own', async () => {
    await general(undefined, { sites: [site('s1', { name: 'Docs', header: 'h1', footer: 'f1' })] });
    await screen.findByDisplayValue('Docs');
    expect(screen.queryByRole('region', { name: 'Built-in header and footer' })).toBeNull();
    expect(screen.queryByLabelText('Footer text')).toBeNull();
  });

  it('clears a menu back to none', async () => {
    const ctx = await general(undefined, { sites: [site('s1', { homePageId: 'p1', headerMenuId: 'mn1' })] });
    await screen.findByDisplayValue('Title s1');
    await chooseOption('Header menu', 'None');
    fireEvent.click(saveButton('General'));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ headerMenuId: null });
  });

  it('keeps Save disabled while the name is empty or too long, the description or the language is wrong', async () => {
    await general();
    await screen.findByDisplayValue('Site s1');
    type('Site name', '');
    expect(saveButton('General').disabled).toBe(true);
    type('Site name', 'x'.repeat(201));
    expect((await screen.findAllByText(/200/)).length).toBeGreaterThan(0);
    expect(saveButton('General').disabled).toBe(true);
    type('Site name', 'Fine');
    type('Description', 'd'.repeat(501));
    expect(saveButton('General').disabled).toBe(true);
    type('Description', 'd'.repeat(500));
    expect(saveButton('General').disabled).toBe(false);
  });

  it('changes the language through the list', async () => {
    const ctx = await general();
    await screen.findByDisplayValue('Site s1');
    await chooseOption('Language', /\(de\)$/);
    fireEvent.click(saveButton('General'));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ language: 'de' });
  });

  it('is read-only without site:design and says so', async () => {
    const ctx = await general(['site:read']);
    await screen.findByDisplayValue('Site s1');
    expect(field('Site name').matches(':disabled')).toBe(true);
    expect(within(screen.getByRole('region', { name: 'General' })).queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.getByText(/needs the design permission/)).toBeTruthy();
    expect(puts(ctx)).toHaveLength(0);
  });

  it('shows a server refusal on the field it names', async () => {
    await general(undefined, { override: (m: string, route: string) => (m === 'PUT' && route === '/sites/s1' ? json({ error: 'Name is taken', code: 'invalid', field: 'name' }, 400) : undefined) });
    await screen.findByDisplayValue('Site s1');
    type('Site name', 'Other');
    fireEvent.click(saveButton('General'));
    expect(await screen.findByText('Name is taken')).toBeTruthy();
  });

  it('warns before leaving with unsaved changes (the Console is told)', async () => {
    const ctx = await general();
    await screen.findByDisplayValue('Site s1');
    expect(ctx.fake.state.unsaved).toBeFalsy();
    type('Description', 'edited');
    await waitFor(() => expect(ctx.fake.state.unsaved).toBe(true));
  });
});

describe('Settings → Address', () => {
  const address = (permissions?: string[], options = {}) => open('&section=address', permissions, options);

  it('asks where the site should be served, with three choices and the current one selected', async () => {
    await address(undefined, { sites: [site('s1', { pathPrefix: '/blog' })] });
    const group = await screen.findByRole('group', { name: 'Where should the site be served?' });
    expect((within(group).getByRole('radio', { name: 'Under a path on this server' }) as HTMLInputElement).checked).toBe(true);
    expect(within(group).getByRole('radio', { name: 'At the root of this server' })).toBeTruthy();
    expect(within(group).getByRole('radio', { name: 'On its own domain' })).toBeTruthy();
    expect((screen.getByLabelText('Path') as HTMLInputElement).value).toBe('blog');
  });

  it('shows the resulting address as a link while it is the saved one, and as text once it is changed', async () => {
    await address(undefined, { sites: [site('s1', { pathPrefix: '/blog' })] });
    const result = await screen.findByRole('status');
    expect(within(result).getByRole('link').getAttribute('href')).toBe('http://localhost:3000/blog');
    fireEvent.change(screen.getByLabelText('Path'), { target: { value: 'news' } });
    await waitFor(() => expect(within(screen.getByRole('status')).queryByRole('link')).toBeNull());
    expect(within(screen.getByRole('status')).getByText(/localhost:3000\/news/)).toBeTruthy();
  });

  it('checks with the server after a pause: a clash is shown next to the field, naming the site, and Save stays disabled', async () => {
    const ctx = await address(undefined, { sites: [site('s1', {}), site('s2', { name: 'Shop', pathPrefix: '/shop' })] });
    await screen.findByLabelText('Path').catch(() => undefined);
    fireEvent.click(await screen.findByRole('radio', { name: 'Under a path on this server' }));
    fireEvent.change(await screen.findByLabelText('Path'), { target: { value: 'shop' } });
    expect(await screen.findByText('Another site already uses this address: Shop.', undefined, { timeout: 2000 })).toBeTruthy();
    expect(saveButton('Address').disabled).toBe(true);
    const checks = ctx.site.calls.filter(c => c.method === 'POST' && c.path.endsWith('/sites/address-check'));
    expect(checks.at(-1)?.body).toEqual({ siteId: 's1', pathPrefix: '/shop', hosts: [] });
    fireEvent.change(screen.getByLabelText('Path'), { target: { value: 'fresh' } });
    await waitFor(() => expect(saveButton('Address').disabled).toBe(false), { timeout: 2000 });
  });

  it('debounces: typing quickly asks the server once', async () => {
    const ctx = await address(undefined, { sites: [site('s1', { pathPrefix: '/blog' })] });
    const path = await screen.findByLabelText('Path');
    await settled();
    const before = ctx.site.calls.filter(c => c.path.endsWith('/address-check')).length;
    for (const v of ['n', 'ne', 'new', 'news']) fireEvent.change(path, { target: { value: v } });
    await settled();
    await waitFor(() => expect(ctx.site.calls.filter(c => c.path.endsWith('/address-check')).length).toBe(before + 1));
  });

  it('refuses reserved and malformed paths inline, before asking the server', async () => {
    const ctx = await address(undefined, { sites: [site('s1', { pathPrefix: '/blog' })] });
    const path = await screen.findByLabelText('Path');
    await settled();
    const before = ctx.site.calls.filter(c => c.path.endsWith('/address-check')).length;
    fireEvent.change(path, { target: { value: 'qd' } });
    expect(await screen.findByText(/cannot be api, ws or qd/)).toBeTruthy();
    expect(path.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(path, { target: { value: 'Bad Path' } });
    expect((await screen.findAllByText(/1 to 3 segments/)).length).toBeGreaterThan(0);
    fireEvent.change(path, { target: { value: 'a/b/c/d' } });
    expect(await screen.findByText('At most 3 segments.')).toBeTruthy();
    expect(saveButton('Address').disabled).toBe(true);
    await settled();
    expect(ctx.site.calls.filter(c => c.path.endsWith('/address-check')).length).toBe(before);
  });

  it('serves the site at the root: no path, a note about the Console and the API', async () => {
    const ctx = await address(undefined, { sites: [site('s1', { pathPrefix: '/blog' })] });
    fireEvent.click(await screen.findByRole('radio', { name: 'At the root of this server' }));
    expect(screen.getByText(/The Console and the API keep their own paths/)).toBeTruthy();
    expect(screen.queryByLabelText('Path')).toBeNull();
    await waitFor(() => expect(saveButton('Address').disabled).toBe(false), { timeout: 2000 });
    fireEvent.click(saveButton('Address'));
    fireEvent.click(await screen.findByRole('button', { name: 'Change address' }));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ pathPrefix: '' });
  });

  it('lists the domains, one per row, with a status each: served, not accepted by the server yet, used by another site', async () => {
    await address(undefined, {
      refusedHosts: ['new.example.org'],
      sites: [site('s1', { hosts: ['a.example.com'] }), site('s2', { name: 'Shop', pathPrefix: '', hosts: ['shop.example.com'] })],
    });
    expect((await screen.findByLabelText('Domain name 1') as HTMLInputElement).value).toBe('a.example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Add a domain' }));
    fireEvent.change(screen.getByLabelText('Domain name 2'), { target: { value: 'new.example.org' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add a domain' }));
    fireEvent.change(screen.getByLabelText('Domain name 3'), { target: { value: 'shop.example.com' } });
    expect(await screen.findByText(/This server does not accept this host yet: add it to the server's allowed hosts \(allowedHosts or QD_ALLOWED_HOSTS\)/, undefined, { timeout: 2000 })).toBeTruthy();
    expect(screen.getByText('Used by another site')).toBeTruthy();
    expect(screen.getByText('Host not allowed')).toBeTruthy();
    expect(screen.getAllByText('Served').length).toBeGreaterThan(0);
    expect(saveButton('Address').disabled).toBe(true);
    // Remove the clashing row
    fireEvent.click(screen.getByRole('button', { name: 'Remove shop.example.com' }));
    await waitFor(() => expect(screen.queryByText('Used by another site')).toBeNull(), { timeout: 2000 });
  });

  it('refuses a row that is not a host name, shows an international name readable, and sends punycode', async () => {
    const ctx = await address(undefined, { sites: [site('s1', { hosts: ['a.example.com'] })] });
    const row = (await screen.findByLabelText('Domain name 1')) as HTMLInputElement;
    fireEvent.change(row, { target: { value: 'not a host' } });
    expect(await screen.findByText(/Host names only/)).toBeTruthy();
    expect(row.getAttribute('aria-invalid')).toBe('true');
    expect(saveButton('Address').disabled).toBe(true);
    fireEvent.change(row, { target: { value: 'Bücher.example' } });
    await waitFor(() => expect(saveButton('Address').disabled).toBe(false), { timeout: 2000 });
    fireEvent.click(saveButton('Address'));
    fireEvent.click(await screen.findByRole('button', { name: 'Change address' }));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ hosts: ['xn--bcher-kva.example'] });
    await waitFor(() => expect((screen.getByLabelText('Domain name 1') as HTMLInputElement).value).toBe('bücher.example'));
  });

  it('confirms a changed address naming the old and the new one, and says what breaks; Cancel changes nothing', async () => {
    const ctx = await address(undefined, { sites: [site('s1', { pathPrefix: '/blog', activeVersionId: 'v1' })] });
    fireEvent.change(await screen.findByLabelText('Path'), { target: { value: 'news' } });
    await waitFor(() => expect(saveButton('Address').disabled).toBe(false), { timeout: 2000 });
    expect(screen.getByText('The site is live: saving moves it to the new address.')).toBeTruthy();
    fireEvent.click(saveButton('Address'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('http://localhost:3000/blog')).toBeTruthy();
    expect(within(dialog).getByText('http://localhost:3000/news')).toBeTruthy();
    expect(within(dialog).getByText(/Links and bookmarks to the old address stop working/)).toBeTruthy();
    expect(within(dialog).getByText(/served at the new address as soon as you save/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(puts(ctx)).toHaveLength(0);
    fireEvent.click(saveButton('Address'));
    fireEvent.click(await screen.findByRole('button', { name: 'Change address' }));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ pathPrefix: '/news' });
    expect(ctx.fake.state.notices).toContainEqual({ message: 'Settings saved', kind: 'success' });
  });

  it('says in the confirmation that the site is built again, and tells when the server rebuilt it', async () => {
    const ctx = await address(undefined, { sites: [site('s1', { pathPrefix: '/blog', activeVersionId: 'v1' })], rebuild: 'rebuilt' });
    fireEvent.change(await screen.findByLabelText('Path'), { target: { value: 'news' } });
    await waitFor(() => expect(saveButton('Address').disabled).toBe(false), { timeout: 2000 });
    fireEvent.click(saveButton('Address'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('The site is built again for the new address when you confirm.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change address' }));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    await waitFor(() => expect(ctx.fake.state.notices).toContainEqual({ message: 'Address changed. The site was rebuilt for the new address.', kind: 'success' }));
    expect(calls(ctx, 'POST', '/sites/s1/versions')).toHaveLength(0);
  });

  it('a server that cannot render keeps the old version: the Console builds the site and uploads it right after the save', async () => {
    const ctx = await address(undefined, { sites: [site('s1', { pathPrefix: '/blog', activeVersionId: 'v1' })], rebuild: 'needed', info: { render: 'client' } });
    fireEvent.change(await screen.findByLabelText('Path'), { target: { value: 'news' } });
    await waitFor(() => expect(saveButton('Address').disabled).toBe(false), { timeout: 2000 });
    fireEvent.click(saveButton('Address'));
    fireEvent.click(await screen.findByRole('button', { name: 'Change address' }));
    await waitFor(() => expect(calls(ctx, 'POST', '/sites/s1/versions')).toHaveLength(1), { timeout: 5000 });
    expect(calls(ctx, 'POST', '/sites/s1/bundle')).toHaveLength(1);
    expect((calls(ctx, 'POST', '/sites/s1/versions')[0].body as { note?: string }).note).toBe('Address changed');
    await waitFor(() => expect(ctx.fake.state.notices).toContainEqual({ message: 'Address changed. The site was rebuilt for the new address.', kind: 'success' }));
  });

  it('says why the rebuild failed and offers Retry', async () => {
    let fail = true;
    const ctx = await address(undefined, {
      sites: [site('s1', { pathPrefix: '/blog', activeVersionId: 'v1' })],
      rebuild: 'needed',
      info: { render: 'client' },
      override: (method, route) => (fail && method === 'POST' && route === '/sites/s1/versions' ? json({ error: 'the build was refused', code: 'invalid_build' }, 400) : undefined),
    });
    fireEvent.change(await screen.findByLabelText('Path'), { target: { value: 'news' } });
    await waitFor(() => expect(saveButton('Address').disabled).toBe(false), { timeout: 2000 });
    fireEvent.click(saveButton('Address'));
    fireEvent.click(await screen.findByRole('button', { name: 'Change address' }));
    const alert = await screen.findByText(/The address was saved, but the site could not be rebuilt for it: The server refused the built site\./, undefined, { timeout: 5000 });
    expect(alert).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(ctx.fake.state.notices).toContainEqual({ message: 'Address changed. The site was rebuilt for the new address.', kind: 'success' }), { timeout: 5000 });
  });

  it('tells under the root choice that the server opens the Console there today', async () => {
    await address(undefined, { sites: [site('s1', { pathPrefix: '/blog' })], consoleRootRedirect: true });
    fireEvent.click(await screen.findByRole('radio', { name: 'At the root of this server' }));
    expect(await screen.findByText(/This server opens the Console at its root address today\. With this site live, visitors get the site there; the Console stays at \/qd\/admin\./, undefined, { timeout: 2000 })).toBeTruthy();
  });

  it('keeps the public address under Advanced: derived and read-only, with Change; saving it needs no address confirmation', async () => {
    const ctx = await address(undefined, { sites: [site('s1', { pathPrefix: '/blog' })] });
    fireEvent.click(await screen.findByRole('button', { name: 'Advanced' }));
    const derived = await screen.findByTestId('derived-address');
    expect(derived.textContent).toBe('http://localhost:3000/blog');
    expect(screen.getByText('Advanced')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    type('Public address', 'https://www.example.com/');
    expect(await screen.findByText('Remove the slash at the end.')).toBeTruthy();
    expect(saveButton('Address').disabled).toBe(true);
    type('Public address', 'https://www.example.com');
    await waitFor(() => expect(saveButton('Address').disabled).toBe(false), { timeout: 2000 });
    fireEvent.click(saveButton('Address'));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ baseUrl: 'https://www.example.com' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('derives the public address from the first own domain with the scheme and port of this Console (never an invented https)', async () => {
    await address(undefined, { sites: [site('s1', { hosts: ['www.example.com', 'example.com'] })] });
    fireEvent.click(await screen.findByRole('button', { name: 'Advanced' }));
    expect((await screen.findByTestId('derived-address')).textContent).toBe('http://www.example.com:3000');
  });

  it('shows the address read-only to someone without site:admin', async () => {
    await address(['site:read', 'site:design'], { sites: [site('s1', { pathPrefix: '/blog' })] });
    expect(await screen.findByText('Only administrators can change the address.')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getAllByText('http://localhost:3000/blog').length).toBeGreaterThan(0);
  });
});

describe('Settings → Search engines and Danger zone', () => {
  it('has the indexing switch with its explanation and the sitemap and robots addresses as links', async () => {
    const ctx = await open('&section=search', undefined, { sites: [site('s1', { pathPrefix: '/blog', activeVersionId: 'v1' })] });
    const region = await screen.findByRole('region', { name: 'Search engines' });
    expect(within(region).getByText(/Search engines may list this site/)).toBeTruthy();
    expect((within(region).getByRole('link', { name: 'http://localhost:3000/blog/sitemap.xml' }) as HTMLAnchorElement).target).toBe('_blank');
    expect(within(region).getByRole('link', { name: 'http://localhost:3000/blog/robots.txt' })).toBeTruthy();
    fireEvent.click(within(region).getByRole('switch', { name: 'Let search engines index this site' }));
    expect(await within(region).findByText('Unsaved changes')).toBeTruthy();
    expect(await within(region).findByText(/asks search engines not to list it/)).toBeTruthy();
    fireEvent.click(within(region).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ indexable: false });
    await waitFor(() => expect(within(region).queryByText('Unsaved changes')).toBeNull());
    expect(ctx.fake.state.notices).toContainEqual({ message: 'Settings saved', kind: 'success' });
  });

  it('does not link the files before the site is published, and the switch is read-only without site:admin', async () => {
    await open('&section=search', ['site:read'], {});
    const region = await screen.findByRole('region', { name: 'Search engines' });
    expect(within(region).queryByRole('link')).toBeNull();
    expect(within(region).getByText(/exist once the site is published/)).toBeTruthy();
    expect((within(region).getByRole('switch') as HTMLInputElement).disabled).toBe(true);
  });

  it('shows the delete button in the kit\'s danger tone', async () => {
    await open('&section=danger');
    const button = await screen.findByRole('button', { name: 'Delete this site…' });
    expect(button.className).toContain('text-error');
    expect(button.closest('[role="group"]')).toBeTruthy();
  });

  it('deletes the site after its name is typed and goes back to the sites', async () => {
    const ctx = await open('&section=danger');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete this site…' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Delete site' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Type the site name to confirm'), { target: { value: 'Site s1' } });
    await waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.click(confirm);
    await waitFor(() => expect(ctx.site.calls.some(c => c.method === 'DELETE' && c.path.endsWith('/sites/s1'))).toBe(true));
    await waitFor(() => expect(ctx.fake.state.path.split('?')[0]).toBe('/'));
    expect(ctx.fake.state.notices).toContainEqual({ message: 'Site Site s1 deleted', kind: 'success' });
  });

  it('keeps the dialog and says why when the delete fails', async () => {
    await open('&section=danger', undefined, { override: (m: string, route: string) => (m === 'DELETE' && route === '/sites/s1' ? json({ error: 'Cannot delete' }, 500) : undefined) });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete this site…' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Type the site name to confirm'), { target: { value: 'Site s1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete site' }));
    expect(await within(dialog).findByText(/Could not delete the site/)).toBeTruthy();
  });
});
