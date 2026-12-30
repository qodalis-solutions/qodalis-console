// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json } from '@qodalis/console-kit/testing';
import { renderSite, unmountSite } from './test/mount';
import { site } from './test/server';

// The kit's folder tree talks to the filesystem API: a stand-in with two folders
vi.mock('@qodalis/console-kit', async importOriginal => ({
  ...(await importOriginal<typeof import('@qodalis/console-kit')>()),
  listRoots: async () => [{ path: '/data', name: 'Data', writable: true }],
  FolderTree: ({ onSelect }: { onSelect: (path: string) => void }) => (
    <div role="tree">
      <button type="button" onClick={() => onSelect('/data/photos')}>photos</button>
      <button type="button" onClick={() => onSelect('/data/site-media')}>site-media</button>
    </div>
  ),
}));

afterEach(unmountSite);

const open = (permissions?: string[], options = {}) => renderSite('/s1?tab=settings', options, permissions);
const card = () => screen.getByRole('region', { name: 'Media' });
const puts = (ctx: Awaited<ReturnType<typeof open>>) => ctx.site.calls.filter(c => c.method === 'PUT' && c.path.endsWith('/sites/s1'));

describe('Settings → General → Media folder', () => {
  it('shows the default and explains it', async () => {
    await open();
    await screen.findByTestId('media-folder');
    expect(screen.getByTestId('media-folder').textContent).toBe('Default folder');
    expect(within(card()).getByText(/named after the site, under the first writable root of Files/)).toBeTruthy();
    expect(within(card()).queryByRole('button', { name: 'Use the default' })).toBeNull();
  });

  it('shows the resolved default folder in monospace under "Default folder"', async () => {
    await open(undefined, { sites: [site('s1', { mediaFolderResolved: '/data/site-media/harbor' })] });
    const resolved = await screen.findByTestId('media-folder-resolved');
    expect(resolved.textContent).toBe('/data/site-media/harbor');
    expect(resolved.className).toContain('font-mono');
    expect(screen.getByTestId('media-folder').textContent).toBe('Default folder');
  });

  it('says there is no writable folder when the server resolves none', async () => {
    await open(undefined, { sites: [site('s1', { mediaFolderResolved: null })] });
    expect(await within(card()).findByText('No writable folder in Files: uploads are not possible until an administrator adds one.')).toBeTruthy();
    expect(screen.queryByTestId('media-folder-resolved')).toBeNull();
  });

  it('shows a set folder as it is, without a resolved line', async () => {
    await open(undefined, { sites: [site('s1', { mediaFolder: '/data/x', mediaFolderResolved: '/data/x' })] });
    expect((await screen.findByTestId('media-folder')).textContent).toBe('/data/x');
    expect(screen.queryByTestId('media-folder-resolved')).toBeNull();
  });

  it('shows a set folder as a path and changes it through the folder pick (site:admin)', async () => {
    const ctx = await open(undefined, { sites: [site('s1', { mediaFolder: '/data/old' })] });
    expect((await screen.findByTestId('media-folder')).textContent).toBe('/data/old');
    expect(screen.getByTestId('media-folder').className).toContain('font-mono');
    fireEvent.click(within(card()).getByRole('button', { name: 'Change' }));
    const dialog = await screen.findByRole('dialog', { name: 'Choose a folder' });
    const use = within(dialog).getByRole('button', { name: 'Use this folder' }) as HTMLButtonElement;
    fireEvent.click(await within(dialog).findByRole('button', { name: 'site-media' }));
    expect(within(dialog).getByText('Folder: /data/site-media')).toBeTruthy();
    fireEvent.click(use);
    await waitFor(() => expect(puts(ctx)).toHaveLength(1));
    expect(puts(ctx)[0].body).toEqual({ mediaFolder: '/data/site-media' });
    await waitFor(() => expect(ctx.fake.state.notices.at(-1)?.message).toBe('Media folder saved'));
  });

  it('goes back to the default', async () => {
    const ctx = await open(undefined, { sites: [site('s1', { mediaFolder: '/data/old' })] });
    await screen.findByTestId('media-folder');
    fireEvent.click(within(card()).getByRole('button', { name: 'Use the default' }));
    await waitFor(() => expect(puts(ctx)[0]?.body).toEqual({ mediaFolder: '' }));
  });

  it('is read-only without site:admin and says so', async () => {
    await open(['site:read', 'site:edit', 'site:design'], { sites: [site('s1', { mediaFolder: '/data/old' })] });
    expect((await screen.findByTestId('media-folder')).textContent).toBe('/data/old');
    expect(within(card()).queryByRole('button', { name: 'Change' })).toBeNull();
    expect(within(card()).getByText('Only administrators of the site can change the media folder.')).toBeTruthy();
  });

  it('shows the server refusal in plain words and keeps the folder', async () => {
    await open(undefined, {
      sites: [site('s1', { mediaFolder: '/data/old' })],
      override: (m, route, body) => (m === 'PUT' && route === '/sites/s1' && (body as { mediaFolder?: string }).mediaFolder !== undefined ? json({ error: 'forbidden', code: 'forbidden' }, 403) : undefined),
    });
    await screen.findByTestId('media-folder');
    fireEvent.click(within(card()).getByRole('button', { name: 'Use the default' }));
    expect((await within(card()).findByRole('alert')).textContent).toBeTruthy();
    expect(screen.getByTestId('media-folder').textContent).toBe('/data/old');
  });
});
