// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { pickRowAction, rowMenuItem } from './test/rowMenu';
import { renderSite, unmountSite } from './test/mount';
import { version } from './test/server';

afterEach(() => {
  unmountSite();
  vi.restoreAllMocks();
});

const open = (permissions?: string[], options = {}) => renderSite('/s1?tab=versions', options, permissions);
const row = (number: number) => screen.getByText(`Version ${number}`).closest('tr') as HTMLElement;
const calls = (ctx: Awaited<ReturnType<typeof open>>, method: string, suffix: string) => ctx.site.calls.filter(c => c.method === method && c.path.endsWith(suffix));

describe('Versions tab', () => {
  it('lists the versions with the active one marked, and their pages', async () => {
    await open(undefined, { versions: [version('v2', 2, { active: true, note: 'Launch', fileCount: 9, routes: [{ pageId: 'p1', path: '/' }, { pageId: 'p2', path: '/about' }] }), version('v1', 1)] });
    expect(await screen.findByText('Version 2')).toBeTruthy();
    expect(within(row(2)).getByText('Active')).toBeTruthy();
    expect(within(row(1)).queryByText('Active')).toBeNull();
    expect(within(row(2)).getByText('Launch')).toBeTruthy();
    expect(within(row(2)).queryByText('/about')).toBeNull();
    fireEvent.click(within(row(2)).getByRole('button', { name: '2 pages' }));
    expect(within(row(2)).getByText('/about')).toBeTruthy();
    expect(within(row(1)).getByRole('button', { name: '1 page' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('activates a version after a confirmation that explains the effect, and reloads the site', async () => {
    const ctx = await open();
    await screen.findByText('Version 1');
    expect(within(row(2)).queryByRole('button', { name: /^Activate/ })).toBeNull();
    fireEvent.click(within(row(1)).getByRole('button', { name: 'Activate Version 1' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('This changes what is live on the site, not the state of the pages in the editor.');
    expect(calls(ctx, 'POST', '/versions/v1/activate')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Activate' }));
    await waitFor(() => expect(calls(ctx, 'POST', '/versions/v1/activate')).toHaveLength(1));
    await waitFor(() => expect(within(row(1)).getByText('Active')).toBeTruthy());
    expect(ctx.fake.state.notices).toContainEqual({ message: 'Version 1 is now live', kind: 'success' });
    expect(ctx.site.calls.filter(c => c.method === 'GET' && c.path.endsWith('/sites/s1')).length).toBeGreaterThan(1);
  });

  it('says which scripts a version would bring back or change when the server refuses it (scripts_differ)', async () => {
    const answer = (body: object) => (method: string, route: string) => (method === 'POST' && route === '/versions/v1/activate' ? json({ error: 'scripts differ', code: 'scripts_differ', ...body }, 403) : undefined);
    const ctx = await open(undefined, { override: answer({ scripts: [{ name: 'Analytics', kind: 'preset', change: 'added' }, { name: 'Chat widget', kind: 'external', change: 'changed' }] }) });
    await screen.findByText('Version 1');
    fireEvent.click(within(row(1)).getByRole('button', { name: 'Activate Version 1' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Activate' }));
    await waitFor(() => expect(ctx.fake.state.notices.map(n => n.message)).toContain('This version would bring back or change these scripts: Analytics, Chat widget. Only someone who may manage scripts can activate it.'));
  });

  it('has a plain sentence when the server names no scripts', async () => {
    const ctx = await open(undefined, { override: (method: string, route: string) => (method === 'POST' && route === '/versions/v1/activate' ? json({ error: 'scripts differ', code: 'scripts_differ' }, 403) : undefined) });
    await screen.findByText('Version 1');
    fireEvent.click(within(row(1)).getByRole('button', { name: 'Activate Version 1' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Activate' }));
    await waitFor(() => expect(ctx.fake.state.notices.map(n => n.message)).toContain('This version would bring back or change scripts of the site. Only someone who may manage scripts can activate it.'));
  });

  it('exports a version as <site name>-v<number>.zip', async () => {
    const created = vi.fn().mockReturnValue('blob:zip');
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() });
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    const ctx = await open();
    await screen.findByText('Version 1');
    await pickRowAction(row(1), 'Export zip');
    await waitFor(() => expect(names).toEqual(['Site s1-v1.zip']));
    expect(calls(ctx, 'GET', '/versions/v1/export')).toHaveLength(1);
  });

  it('shows a failed export', async () => {
    const ctx = await open(undefined, { override: (_m: string, route: string) => (route.endsWith('/export') ? json({ error: 'no zip' }, 500) : undefined) });
    await screen.findByText('Version 1');
    await pickRowAction(row(1), 'Export zip');
    await waitFor(() => expect(ctx.fake.state.notices.some(n => n.kind === 'error' && n.message.includes('Could not export version 1'))).toBe(true));
  });

  it('deletes an inactive version after a confirmation, and refuses to delete the active one', async () => {
    const ctx = await open();
    await screen.findByText('Version 1');
    const activeDelete = await rowMenuItem(row(2), 'Delete');
    expect(activeDelete.getAttribute('aria-disabled')).toBe('true');
    expect(activeDelete.title).toBe('The active version cannot be deleted. Activate another version first.');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await pickRowAction(row(1), 'Delete');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls(ctx, 'DELETE', '/versions/v1')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText('Version 1')).toBeNull());
    expect(screen.getByText('Version 2')).toBeTruthy();
  });

  it('shows a delete error', async () => {
    const ctx = await open(undefined, { override: (m: string, route: string) => (m === 'DELETE' && route === '/versions/v1' ? json({ error: 'in use' }, 409) : undefined) });
    await screen.findByText('Version 1');
    await pickRowAction(row(1), 'Delete');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(ctx.fake.state.notices.some(n => n.kind === 'error')).toBe(true));
  });

  it('hides export and delete without site:admin, and activate without site:publish', async () => {
    await open(['site:read', 'site:publish']);
    await screen.findByText('Version 1');
    expect(screen.getByRole('button', { name: 'Activate Version 1' })).toBeTruthy();
    expect(within(row(1)).queryByRole('button', { name: 'More actions' })).toBeNull();
    unmountSite();
    await open(['site:read', 'site:admin']);
    await screen.findByText('Version 1');
    expect(screen.queryByRole('button', { name: /^Activate/ })).toBeNull();
    expect((await rowMenuItem(row(1), 'Export zip')).disabled).toBe(false);
  });

  it('says nothing is published yet and leads to the Pages tab', async () => {
    const ctx = await open(undefined, { versions: [] });
    expect(await screen.findByText('Nothing published yet. Publish from the Pages tab.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Go to Pages' }));
    await waitFor(() => expect(ctx.fake.state.path).not.toContain('tab=versions'));
  });

  it('pages the list through the query', async () => {
    const many = Array.from({ length: 25 }, (_, i) => version(`v${25 - i}`, 25 - i, { active: i === 0 }));
    const ctx = await renderSite('/s1?tab=versions&size=20', { versions: many });
    await screen.findByText('Version 25');
    expect(screen.queryByText('Version 2')).toBeNull();
    expect(ctx.site.calls.some(c => c.path.includes('/versions?') && c.path.includes('size=20'))).toBe(true);
  });

  it('shows a load error with a retry', async () => {
    await open(undefined, { override: (_m: string, route: string) => (route === '/sites/s1/versions' ? json({ error: 'down' }, 500) : undefined) });
    expect(await screen.findByText('Could not load the versions')).toBeTruthy();
    expect(screen.getByRole('button', { name: /retry/i })).toBeTruthy();
  });
});
