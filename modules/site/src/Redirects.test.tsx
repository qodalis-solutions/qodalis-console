// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { pickRowAction, rowMenuItem, rowOf } from './test/rowMenu';
import { renderSite, unmountSite } from './test/mount';
import { redirect } from './test/server';

afterEach(unmountSite);

const open = (permissions?: string[], options = {}) => renderSite('/s1?tab=redirects', options, permissions);
const posts = (ctx: Awaited<ReturnType<typeof open>>) => ctx.site.calls.filter(c => c.method === 'POST' && c.path.endsWith('/sites/s1/redirects'));
const field = (name: string) => screen.getByLabelText(new RegExp(`^${name}`)) as HTMLInputElement;
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const submit = () => screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement;

async function openDialog(ctx?: Awaited<ReturnType<typeof open>>) {
  const c = ctx ?? (await open());
  await screen.findByText('/old-r1');
  fireEvent.click(screen.getByRole('button', { name: 'Add redirect' }));
  await screen.findByRole('dialog');
  return c;
}

describe('Redirects tab', () => {
  it('lists the redirects, marking the automatic ones', async () => {
    await open(undefined, { redirects: [redirect('r1'), redirect('r2', { auto: true })] });
    const manual = (await screen.findByText('/old-r1')).closest('tr') as HTMLElement;
    const auto = screen.getByText('/old-r2').closest('tr') as HTMLElement;
    expect(within(manual).getByText('/new-r1')).toBeTruthy();
    expect(within(manual).getByText('Manual')).toBeTruthy();
    expect(within(auto).getByText('Automatic')).toBeTruthy();
  });

  it('explains what redirects are when there are none', async () => {
    await open(undefined, { redirects: [] });
    expect(await screen.findByText('No redirects yet.')).toBeTruthy();
    expect(screen.getByText(/sends visitors from an old address to a new one/)).toBeTruthy();
  });

  it('adds a redirect, with Save disabled while the paths are invalid', async () => {
    const ctx = await openDialog();
    expect(submit().disabled).toBe(true);
    type('From', 'old');
    fireEvent.blur(field('From'));
    expect(await screen.findByText('Start with a slash, for example /page.')).toBeTruthy();
    type('From', '/a//b');
    expect(await screen.findByText('Remove the double slash (//).')).toBeTruthy();
    type('From', '/');
    expect(await screen.findByText('The home page cannot be redirected.')).toBeTruthy();
    type('From', '/old page');
    expect(await screen.findByText('Spaces are not allowed.')).toBeTruthy();
    type('From', '/gone');
    type('To', 'https://');
    fireEvent.blur(field('To'));
    expect(await screen.findByText('Enter a full address like https://example.com.')).toBeTruthy();
    expect(submit().disabled).toBe(true);
    type('To', 'https://example.com/new');
    expect(submit().disabled).toBe(false);
    fireEvent.click(submit());
    await waitFor(() => expect(posts(ctx)).toHaveLength(1));
    expect(posts(ctx)[0].body).toEqual({ fromPath: '/gone', toPath: 'https://example.com/new' });
    expect(await screen.findByText('/gone')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(ctx.fake.state.notices).toContainEqual({ message: 'Redirect added', kind: 'success' });
  });

  it('shows a duplicate refusal under the from path', async () => {
    const ctx = await openDialog(await open(undefined, { override: (m: string, route: string) => (m === 'POST' && route.endsWith('/redirects') ? json({ error: 'Already redirected', code: 'conflict' }, 409) : undefined) }));
    type('From', '/old-r1');
    type('To', '/x');
    fireEvent.click(submit());
    expect(await screen.findByText('Already redirected')).toBeTruthy();
    expect(field('From').getAttribute('aria-invalid')).toBe('true');
    expect(posts(ctx)).toHaveLength(1);
  });

  it('maps a 400 with a field onto that field', async () => {
    await openDialog(await open(undefined, { override: (m: string, route: string) => (m === 'POST' && route.endsWith('/redirects') ? json({ error: 'Loops back to itself', code: 'invalid', field: 'toPath' }, 400) : undefined) }));
    type('From', '/a');
    type('To', '/b');
    fireEvent.click(submit());
    expect(await screen.findByText('Loops back to itself')).toBeTruthy();
    expect(field('To').getAttribute('aria-invalid')).toBe('true');
  });

  it('deletes a redirect after a confirmation', async () => {
    const ctx = await open();
    await screen.findByText('/old-r1');
    await pickRowAction(rowOf('/old-r1'), 'Delete');
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Delete the redirect from /old-r1?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(ctx.site.calls.some(c => c.method === 'DELETE' && c.path.endsWith('/redirects/r1'))).toBe(true));
    await waitFor(() => expect(screen.queryByText('/old-r1')).toBeNull());
  });

  it('hides Add and Delete without site:publish', async () => {
    await open(['site:read']);
    await screen.findByText('/old-r1');
    expect(screen.queryByRole('button', { name: 'Add redirect' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
  });

  it('shows a load error with a retry', async () => {
    await open(undefined, { override: (_m: string, route: string) => (route === '/sites/s1/redirects' ? json({ error: 'down' }, 500) : undefined) });
    expect(await screen.findByText('Could not load the redirects')).toBeTruthy();
  });
});
