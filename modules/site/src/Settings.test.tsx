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

const open = (permissions?: string[], options = {}) => renderSite('/s1?tab=settings', options, permissions);
const field = (name: string) => screen.getByLabelText(new RegExp(`^${name}`)) as HTMLInputElement;
const type = (name: string, value: string) => {
  fireEvent.change(field(name), { target: { value } });
  fireEvent.blur(field(name));
};
const puts = (ctx: Awaited<ReturnType<typeof open>>) => ctx.site.calls.filter(c => c.method === 'PUT' && c.path.endsWith('/sites/s1'));
const section = (name: string) => screen.getByRole('region', { name });
const save = (name: string) => within(section(name)).getByRole('button', { name: 'Save' }) as HTMLButtonElement;

describe('Settings tab: Site section', () => {
  it('shows the site, and sends only the changed fields', async () => {
    const ctx = await open();
    await screen.findByDisplayValue('Title s1');
    expect(save('Site').disabled).toBe(true);
    type('Site title', 'A new title');
    fireEvent.click(within(section('Site')).getByRole('button', { name: 'Logo: none' }));
    await chooseOption('Header menu', 'Menu mn1');
    expect(save('Site').disabled).toBe(false);
    fireEvent.click(save('Site'));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ title: 'A new title', logoMediaId: 'm2', headerMenuId: 'mn1' });
    await waitFor(() => expect(ctx.fake.state.notices).toContainEqual({ message: 'Settings saved', kind: 'success' }));
    await waitFor(() => expect(save('Site').disabled).toBe(true));
    // a second save sends only what changed since the first
    fireEvent.click(within(section('Site')).getByRole('button', { name: 'Clear Logo' }));
    fireEvent.click(save('Site'));
    await waitFor(() => expect(puts(ctx)).toHaveLength(2));
    expect(puts(ctx)[1].body).toEqual({ logoMediaId: null });
  });

  it('clears a menu back to none', async () => {
    const ctx = await open(undefined, { sites: [site('s1', { homePageId: 'p1', headerMenuId: 'mn1' })] });
    await screen.findByDisplayValue('Title s1');
    await chooseOption('Header menu', 'None');
    fireEvent.click(save('Site'));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ headerMenuId: null });
  });

  it('validates the lengths and the language, with Save disabled', async () => {
    await open();
    await screen.findByDisplayValue('Title s1');
    type('Name', '');
    expect(save('Site').disabled).toBe(true);
    type('Name', 'x'.repeat(201));
    fireEvent.blur(field('Name'));
    expect((await screen.findAllByText(/at most 200|200/i)).length).toBeGreaterThan(0);
    expect(save('Site').disabled).toBe(true);
    type('Name', 'Fine');
    type('Description', 'd'.repeat(501));
    expect(save('Site').disabled).toBe(true);
    type('Description', 'd'.repeat(500));
    type('Footer text', 'f'.repeat(2001));
    expect(save('Site').disabled).toBe(true);
    type('Footer text', 'f'.repeat(2000));
    expect(save('Site').disabled).toBe(false);
    type('Footer text', '');
    type('Site title', '');
    expect(save('Site').disabled).toBe(true);
    type('Site title', 'ok');
    expect(save('Site').disabled).toBe(false);
  });

  it('changes the language through the list', async () => {
    const ctx = await open();
    await screen.findByDisplayValue('Title s1');
    await chooseOption('Language', /\(de\)$/);
    fireEvent.click(save('Site'));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ language: 'de' });
  });

  it('is read-only without site:design, and a designer never sends address fields', async () => {
    const ctx = await open(['site:read']);
    await screen.findByDisplayValue('Title s1');
    expect(field('Name').matches(':disabled')).toBe(true);
    expect(within(section('Site')).queryByRole('button', { name: 'Save' })).toBeNull();
    expect(within(section('Address')).queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByLabelText(/^Path prefix/)).toBeNull();
    expect(within(section('Address')).getByText('Server root')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete this site…' })).toBeNull();
    expect(puts(ctx)).toHaveLength(0);
  });

  it('lets a designer without site:admin save the site section only', async () => {
    const ctx = await open(['site:read', 'site:design']);
    await screen.findByDisplayValue('Title s1');
    expect(screen.queryByLabelText(/^Path prefix/)).toBeNull();
    expect(screen.getByText('Only administrators can change the address.')).toBeTruthy();
    type('Site title', 'Designed');
    fireEvent.click(save('Site'));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ title: 'Designed' });
  });

  it('shows a server refusal on the field it names', async () => {
    await open(undefined, { override: (m: string, route: string) => (m === 'PUT' && route === '/sites/s1' ? json({ error: 'Name is taken', code: 'invalid', field: 'name' }, 400) : undefined) });
    await screen.findByDisplayValue('Title s1');
    type('Name', 'Other');
    fireEvent.click(save('Site'));
    expect(await screen.findByText('Name is taken')).toBeTruthy();
  });
});

describe('Settings tab: Address section', () => {
  it('sends only the changed address fields, with the hosts as a clean list', async () => {
    const ctx = await open();
    await screen.findByDisplayValue('Title s1');
    expect(save('Address').disabled).toBe(true);
    type('Path prefix', '/blog');
    type('Host names', ' WWW.Example.com \n\nexample.com ');
    fireEvent.click(within(section('Address')).getByRole('switch', { name: 'Let search engines index this site' }));
    fireEvent.click(save('Address'));
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ pathPrefix: '/blog', hosts: ['www.example.com', 'example.com'], indexable: false });
    await waitFor(() => expect(save('Address').disabled).toBe(true));
  });

  it('validates the prefix, hosts and base address before saving', async () => {
    await open();
    await screen.findByDisplayValue('Title s1');
    type('Path prefix', 'blog');
    expect(await screen.findByText('Start with a slash, for example /blog.')).toBeTruthy();
    expect(save('Address').disabled).toBe(true);
    type('Path prefix', '/api');
    expect(await screen.findByText('The first part cannot be api, ws or qd.')).toBeTruthy();
    type('Path prefix', '/Blog');
    expect(await screen.findByText(/Use up to three parts/)).toBeTruthy();
    type('Path prefix', '');
    type('Host names', 'example.com:8080');
    expect(await screen.findByText(/Use plain host names/)).toBeTruthy();
    expect(save('Address').disabled).toBe(true);
    type('Host names', '');
    type('Base address', 'https://example.com/');
    expect(await screen.findByText('Remove the slash at the end.')).toBeTruthy();
    type('Base address', 'example.com');
    expect(await screen.findByText(/starting with http/)).toBeTruthy();
    type('Base address', 'https://example.com');
    expect(save('Address').disabled).toBe(false);
  });

  it('shows address_taken on the prefix and hosts that changed', async () => {
    await open(undefined, { override: (m: string, route: string) => (m === 'PUT' && route === '/sites/s1' ? json({ error: 'Another site uses this address', code: 'address_taken' }, 409) : undefined) });
    await screen.findByDisplayValue('Title s1');
    type('Path prefix', '/blog');
    type('Host names', 'a.example.com');
    fireEvent.click(save('Address'));
    expect(await screen.findAllByText('Another site already uses this address.')).toHaveLength(2);
    expect(field('Path prefix').getAttribute('aria-invalid')).toBe('true');
    expect(field('Host names').getAttribute('aria-invalid')).toBe('true');
  });

  it('explains the prefix and hosts', async () => {
    await open();
    await screen.findByDisplayValue('Title s1');
    expect(screen.getByText(/Leave empty to serve the site at the server’s root/)).toBeTruthy();
    expect(screen.getByText(/must also be in the server’s allowed hosts/)).toBeTruthy();
  });
});

describe('Settings tab: delete the site', () => {
  it('needs the name typed, deletes and goes back to the sites', async () => {
    const ctx = await open();
    await screen.findByDisplayValue('Title s1');
    fireEvent.click(screen.getByRole('button', { name: 'Delete this site…' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Delete site' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Site name'), { target: { value: 'site s1' } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Site name'), { target: { value: 'Site s1' } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(ctx.site.calls.some(c => c.method === 'DELETE' && c.path.endsWith('/sites/s1'))).toBe(true));
    await waitFor(() => expect(ctx.fake.state.path.split('?')[0]).toBe('/'));
    expect(ctx.fake.state.notices).toContainEqual({ message: 'Site Site s1 deleted', kind: 'success' });
  });

  it('keeps the dialog and tells why when the delete fails', async () => {
    const ctx = await open(undefined, { override: (m: string, route: string) => (m === 'DELETE' && route === '/sites/s1' ? json({ error: 'Cannot delete' }, 500) : undefined) });
    await screen.findByDisplayValue('Title s1');
    fireEvent.click(screen.getByRole('button', { name: 'Delete this site…' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Site name'), { target: { value: 'Site s1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete site' }));
    await waitFor(() => expect(ctx.fake.state.notices.some(n => n.kind === 'error')).toBe(true));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
